import { useEffect, useRef } from 'react';
import QRCode from 'qrcode';

interface Props {
  secret: string;
  email: string;
  issuer?: string;
}

export default function TOTPQRCode({ secret, email, issuer = 'PH-Tax-App' }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!canvasRef.current || !secret) return;
    const url = `otpauth://totp/${issuer}:${encodeURIComponent(email)}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
    QRCode.toCanvas(canvasRef.current, url, { width: 200, margin: 2 });
  }, [secret, email, issuer]);

  if (!secret) return null;

  return <canvas ref={canvasRef} className="rounded-lg block mx-auto" />;
}
