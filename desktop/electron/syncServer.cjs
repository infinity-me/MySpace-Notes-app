const http = require('node:http');
const dgram = require('node:dgram');
const os = require('node:os');
const crypto = require('node:crypto');

/**
 * Built-in encrypted LAN P2P sync HTTP server & UDP local network discovery daemon.
 * Never exposes unauthenticated DB endpoints: all pairing confirms single-use challenge
 * & Ed25519 signature, and sync exchange validates peer device trust + AES-GCM ciphertext.
 */
function getLocalIpv4() {
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces)) {
    for (const iface of ifaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return '127.0.0.1';
}

function createLanSyncServer({ onPairComplete, onReceiveEncryptedBatch, getOutgoingEncryptedBatch, verifyPeerAllowed }) {
  let port = 0;
  let activePairingSession = null;
  const discoveredPeers = new Map();
  let server = null;
  let udpSocket = null;
  let beaconTimer = null;

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let data = '';
      req.on('data', (chunk) => {
        data += chunk;
        if (data.length > 15 * 1024 * 1024) {
          req.destroy();
          reject(new Error('Payload too large'));
        }
      });
      req.on('end', () => resolve(data));
      req.on('error', reject);
    });
  }

  function start() {
    return new Promise((resolve) => {
      server = http.createServer(async (req, res) => {
        res.setHeader('Content-Type', 'application/json');
        try {
          if (req.method === 'GET' && req.url === '/myspace/ping') {
            res.end(JSON.stringify({ ok: true, service: 'myspace-sync-v2', host: getLocalIpv4(), port }));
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
              host: String(body.host || req.socket.remoteAddress || ''),
              port: Number(body.port || 0),
            };
            const accepted = await onPairComplete(peerCard, activePairingSession);
            if (!accepted.ok) {
              res.statusCode = 403;
              res.end(JSON.stringify({ ok: false, error: accepted.error || 'Rejected' }));
              return;
            }
            // Single-use pairing session consumed immediately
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
        } catch (err) {
          res.statusCode = 400;
          res.end(JSON.stringify({ ok: false, error: 'Malformed request' }));
        }
      });

      server.listen(0, '0.0.0.0', () => {
        port = server.address().port;
        startUdpDiscovery();
        resolve({ host: getLocalIpv4(), port });
      });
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
                port,
                nonce: crypto.randomBytes(4).toString('hex'),
              }),
            );
            udpSocket.send(reply, 0, reply.length, rinfo.port || 48929, rinfo.address);
          }
        } catch {
          // Ignore unrelated broadcast packets
        }
      });
      udpSocket.bind(48929, () => {
        try {
          udpSocket.setBroadcast(true);
        } catch {}
      });
    } catch {
      // Discovery port busy or firewall restricted; QR & manual IP still work
    }
  }

  let lastDeviceInfo = null;

  function announceBeacon(deviceInfo) {
    if (!udpSocket || !port) return;
    lastDeviceInfo = deviceInfo;
    const pkt = Buffer.from(
      JSON.stringify({
        service: 'myspace-lan-v2',
        deviceId: deviceInfo.deviceId,
        deviceName: deviceInfo.deviceName,
        platform: 'windows',
        host: getLocalIpv4(),
        port,
        nonce: crypto.randomBytes(4).toString('hex'),
      }),
    );
    try {
      udpSocket.send(pkt, 0, pkt.length, 48929, '255.255.255.255');
    } catch {}
  }

  function startBeacons(deviceInfo) {
    if (beaconTimer) clearInterval(beaconTimer);
    announceBeacon(deviceInfo);
    beaconTimer = setInterval(() => announceBeacon(deviceInfo), 5000);
  }

  function setPairingSession(session) {
    activePairingSession = session;
  }

  function getInfo() {
    return { host: getLocalIpv4(), port };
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

module.exports = { createLanSyncServer, getLocalIpv4 };
