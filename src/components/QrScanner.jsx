import { useEffect, useRef, useState } from "react";

export default function QrScanner({ onResult }) {
  const videoRef = useRef(null);
  const [status, setStatus] = useState("starting");

  useEffect(() => {
    let stream;
    let stopped = false;
    let timer;

    async function start() {
      if (!("BarcodeDetector" in window)) {
        setStatus("unsupported");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (stopped) return;
        const video = videoRef.current;
        video.srcObject = stream;
        await video.play();
        setStatus("scanning");
        const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
        const tick = async () => {
          if (stopped) return;
          try {
            const codes = await detector.detect(video);
            if (codes.length) {
              onResult(codes[0].rawValue);
              return;
            }
          } catch {
            // frame belum siap
          }
          timer = setTimeout(tick, 250);
        };
        tick();
      } catch (error) {
        setStatus(error?.name === "NotAllowedError" ? "denied" : "error");
      }
    }

    start();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [onResult]);

  return (
    <div className="space-y-2">
      <div className="relative overflow-hidden rounded-xl bg-black">
        <video ref={videoRef} playsInline muted className="aspect-square w-full object-cover" />
        <div className="pointer-events-none absolute inset-[18%] rounded-xl border-4 border-white/80" />
      </div>
      {status === "starting" && <p className="text-center text-sm text-gray-500">Membuka kamera...</p>}
      {status === "scanning" && <p className="text-center text-sm text-gray-500">Arahkan kamera ke QR stiker.</p>}
      {status === "unsupported" && <p className="text-center text-sm text-amber-700">Browser ini tidak mendukung scan QR. Gunakan Chrome Android, atau cari item secara manual.</p>}
      {status === "denied" && <p className="text-center text-sm text-red-700">Izin kamera ditolak. Izinkan kamera untuk situs ini di pengaturan Chrome.</p>}
      {status === "error" && <p className="text-center text-sm text-red-700">Kamera tidak bisa dibuka.</p>}
    </div>
  );
}
