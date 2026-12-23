const http = require('node:http');
const dgram = require('node:dgram');
const os = require('node:os');
const crypto = require('node:crypto');

const DISCOVERY_PORT = 48929;
const PREFERRED_LAN_HTTP_PORT = 48930;

const VIRTUAL_NIC_RE = /\b(vEthernet|Hyper-V|WSL|VirtualBox|VMware|Docker|Tailscale|ZeroTier|WireGuard|NordLynx|Proton|Loopback|Bluetooth|TAP|TUN)\b/i;

function ipToLong(ip) {
  const parts = String(ip).split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return 0;
  return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0;
}

function longToIp(num) {
  return [(num >>> 24) & 255, (num >>> 16) & 255, (num >>> 8) & 255, num & 255].join('.');
}

function computeDirectedBroadcast(address, netmask) {
  const ip = ipToLong(address);
  const mask = ipToLong(netmask);
  if (!ip || !mask) return '255.255.255.255';
  return longToIp((ip | (~mask >>> 0)) >>> 0);
}

function listPhysicalLanInterfaces() {
  const ifaces = os.networkInterfaces();
  const candidates = [];

  for (const name of Object.keys(ifaces)) {
    const isVirtualName = VIRTUAL_NIC_RE.test(name);
    for (const iface of ifaces[name] || []) {
      if (iface.family !== 'IPv4' || iface.internal) continue;
      if (!iface.address || iface.address.startsWith('169.254.') || iface.address === '0.0.0.0') continue;

      let score = isVirtualName ? -200 : 50;
      const lname = name.toLowerCase();
      if (!isVirtualName) {
        if (lname.includes('wi-fi') || lname.includes('wifi') || lname.startsWith('wlan')) score += 100;
        else if (lname.includes('ethernet') || lname.startsWith('eth') || /^en\d/.test(lname)) score += 80;
      }
      if (iface.address.startsWith('192.168.')) score += 40;
      else if (iface.address.startsWith('10.')) score += 25;
      else if (/^172\.(1[6-9]|2\d|3[01])\./.test(iface.address)) score += 20;

      candidates.push({
        name,
        address: iface.address,
        broadcast: computeDirectedBroadcast(iface.address, iface.netmask),
        isVirtual: isVirtualName,
        score,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const physical = candidates.filter((c) => !c.isVirtual);
  return physical.length > 0 ? physical : candidates;
}

function getLocalIpv4() {
  const list = listPhysicalLanInterfaces();
  return list[0]?.address || '127.0.0.1';
}

function getLocalIpv4List() {
  return listPhysicalLanInterfaces().map((c) => c.address);
}

function readBody(req, maxBytes = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function createLanSyncServer(handlers) {
  const {
    verifyPeerAllowed,
    onPairComplete,
    onReceiveEncryptedBatch,
    getOutgoingEncryptedBatch,
  } = handlers;

  let server = null;
  let udpSocket = null;
  let port = 0;
  let activePairingSession = null;
  let beaconTimer = null;
  let lastDeviceInfo = null;
  const discoveredPeers = new Map();

  function start({ preferredPort = PREFERRED_LAN_HTTP_PORT } = {}) {
    return new Promise((resolve, reject) => {
      server = http.createServer(async (req, res) => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        try {
          if (req.method === 'GET' && req.url === '/myspace/ping') {
            res.end(
              JSON.stringify({
                ok: true,
                service: 'myspace-sync-v2',
                deviceId: lastDeviceInfo?.deviceId || '',
                deviceName: lastDeviceInfo?.deviceName || 'MySpace Desktop',
                host: getLocalIpv4(),
                hosts: getLocalIpv4List(),
                port,
              }),
            );
            return;
          }

          if (req.method === 'POST' && req.url === '/myspace/pair/confirm') {
            const raw = await readBody(req);
            const body = JSON.parse(raw || '{}');
            if (!activePairingSession || Date.now() > activePairingSession.expiresAt) {
              res.statusCode = 403;
              res.end(JSON.stringify({ ok: false, error: 'Pairing session expired or inactive' }));
              return;
            }
            if (body.challenge !== activePairingSession.challenge) {
              res.statusCode = 403;
              res.end(JSON.stringify({ ok: false, error: 'Invalid pairing challenge' }));
              return;
            }
            const peerCard = {
              deviceId: String(body.deviceId || ''),
              deviceName: String(body.deviceName || 'Mobile Device'),
              platform: String(body.platform || 'android'),
              ed25519PublicB64: String(body.edPub || ''),
              x25519PublicB64: String(body.xPub || ''),
              verifyCode: String(body.verifyCode || ''),
              signatureB64: String(body.signatureB64 || ''),
              host: String(body.host || req.socket.remoteAddress || '').replace(/^::ffff:/, ''),
              port: Number(body.port || 0),
            };
            const accepted = await onPairComplete(peerCard, activePairingSession);
            if (!accepted.ok) {
              res.statusCode = 403;
              res.end(JSON.stringify({ ok: false, error: accepted.error || 'Rejected' }));
              return;
            }
            activePairingSession = null;
            res.end(JSON.stringify({ ok: true, desktopCard: accepted.desktopCard }));
            return;
          }

          if (req.method === 'POST' && req.url === '/myspace/sync/exchange') {
            const raw = await readBody(req);
            const body = JSON.parse(raw || '{}');
            const peerDeviceId = String(body.deviceId || '');
            const allowed = await verifyPeerAllowed(peerDeviceId);
            if (!allowed) {
              res.statusCode = 403;
              res.end(JSON.stringify({ ok: false, error: 'Unpaired or revoked device rejected' }));
              return;
            }
            const result = await onReceiveEncryptedBatch(peerDeviceId, body);
            if (!result.ok) {
              res.statusCode = 403;
              res.end(JSON.stringify({ ok: false, error: result.error || 'Verification failed' }));
              return;
            }
            const outgoing = await getOutgoingEncryptedBatch(peerDeviceId, String(body.sinceHlc || ''));
            res.end(JSON.stringify({ ok: true, applied: result.applied, outgoing }));
            return;
          }

          res.statusCode = 404;
          res.end(JSON.stringify({ ok: false, error: 'Not found' }));
        } catch {
          res.statusCode = 400;
          res.end(JSON.stringify({ ok: false, error: 'Malformed request' }));
        }
      });

      const onListening = () => {
        port = server.address().port;
        startUdpDiscovery();
        resolve({ host: getLocalIpv4(), hosts: getLocalIpv4List(), port });
      };

      server.once('error', (err) => {
        if ((err.code === 'EADDRINUSE' || err.code === 'EACCES') && preferredPort !== 0) {
          server.once('error', reject);
          server.listen(0, '0.0.0.0', onListening);
        } else {
          reject(err);
        }
      });

      server.listen(preferredPort, '0.0.0.0', onListening);
    });
  }

  function startUdpDiscovery() {
    try {
      udpSocket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      udpSocket.on('message', (msg, rinfo) => {
        try {
          const parsed = JSON.parse(msg.toString('utf8'));
          if (parsed && parsed.service === 'myspace-lan-v2' && parsed.port) {
            discoveredPeers.set(parsed.deviceId || `${rinfo.address}:${parsed.port}`, {
              deviceId: parsed.deviceId,
              deviceName: parsed.deviceName,
              platform: parsed.platform,
              host: rinfo.address,
              hosts: Array.isArray(parsed.hosts) ? parsed.hosts : [rinfo.address],
              port: parsed.port,
              seenAt: Date.now(),
            });
          } else if (parsed && parsed.service === 'myspace-lan-probe' && lastDeviceInfo && port) {
            const reply = Buffer.from(
              JSON.stringify({
                service: 'myspace-lan-v2',
                deviceId: lastDeviceInfo.deviceId,
                deviceName: lastDeviceInfo.deviceName,
                platform: 'windows',
                host: getLocalIpv4(),
                hosts: getLocalIpv4List(),
                port,
                nonce: crypto.randomBytes(4).toString('hex'),
              }),
            );
            udpSocket.send(reply, 0, reply.length, rinfo.port || DISCOVERY_PORT, rinfo.address);
          }
        } catch {
          // Ignore malformed broadcast packets
        }
      });
      udpSocket.bind(DISCOVERY_PORT, () => {
        try {
          udpSocket.setBroadcast(true);
        } catch {}
      });
    } catch {
      // Discovery port busy or firewall restricted; QR & manual IP still work
    }
  }

  function announceBeacon(deviceInfo) {
    lastDeviceInfo = deviceInfo;
    if (!udpSocket || !port || !deviceInfo?.deviceId) return;
    const pkt = Buffer.from(
      JSON.stringify({
        service: 'myspace-lan-v2',
        deviceId: deviceInfo.deviceId,
        deviceName: deviceInfo.deviceName,
        platform: 'windows',
        host: getLocalIpv4(),
        hosts: getLocalIpv4List(),
        port,
        nonce: crypto.randomBytes(4).toString('hex'),
      }),
    );
    const targets = new Set(['255.255.255.255']);
    for (const iface of listPhysicalLanInterfaces()) {
      if (iface.broadcast) targets.add(iface.broadcast);
    }
    for (const target of targets) {
      try {
        udpSocket.send(pkt, 0, pkt.length, DISCOVERY_PORT, target);
      } catch {}
    }
  }

  function startBeacons(deviceInfo) {
    lastDeviceInfo = deviceInfo;
    if (beaconTimer) clearInterval(beaconTimer);
    announceBeacon(deviceInfo);
    beaconTimer = setInterval(() => announceBeacon(deviceInfo), 5000);
  }

  function setPairingSession(session) {
    activePairingSession = session;
  }

  function getInfo() {
    return { host: getLocalIpv4(), hosts: getLocalIpv4List(), port };
  }

  function getDiscoveredPeers() {
    const cutoff = Date.now() - 25_000;
    return Array.from(discoveredPeers.values()).filter((p) => p.seenAt >= cutoff);
  }

  function stop() {
    if (beaconTimer) clearInterval(beaconTimer);
    try { udpSocket?.close(); } catch {}
    try { server?.closeAllConnections?.(); } catch {}
    try { server?.close(); } catch {}
  }

  return {
    start,
    startBeacons,
    setPairingSession,
    getInfo,
    getDiscoveredPeers,
    stop,
  };
}

module.exports = { createLanSyncServer, getLocalIpv4, getLocalIpv4List };
