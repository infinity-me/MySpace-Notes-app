import React, { useMemo } from 'react';
import { View } from 'react-native';
import QRCode from 'qrcode';
import Svg, { Rect } from 'react-native-svg';

export function QrSvg({
  value,
  size = 196,
  fgColor = '#1E1A14',
  bgColor = '#FFFFFF',
}: {
  value: string;
  size?: number;
  fgColor?: string;
  bgColor?: string;
}) {
  const modules = useMemo(() => {
    try {
      const qr = QRCode.create(value || 'myspace://pair', { errorCorrectionLevel: 'M' });
      const count = qr.modules.size;
      const cells: Array<{ x: number; y: number }> = [];
      for (let r = 0; r < count; r++) {
        for (let c = 0; c < count; c++) {
          if (qr.modules.get(r, c)) {
            cells.push({ x: c, y: r });
          }
        }
      }
      return { count, cells };
    } catch {
      return { count: 1, cells: [] };
    }
  }, [value]);

  const pad = 2;
  const vbSize = modules.count + pad * 2;

  return (
    <View
      style={{
        width: size,
        height: size,
        backgroundColor: bgColor,
        padding: 8,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Svg width="100%" height="100%" viewBox={`0 0 ${vbSize} ${vbSize}`}>
        <Rect x={0} y={0} width={vbSize} height={vbSize} fill={bgColor} />
        {modules.cells.map((cell, i) => (
          <Rect
            key={i}
            x={cell.x + pad}
            y={cell.y + pad}
            width={1}
            height={1}
            fill={fgColor}
          />
        ))}
      </Svg>
    </View>
  );
}
