import React, { useEffect, useRef } from 'react';
import { bufferToWaveformData } from './audioUtils';

interface WaveformProps {
  buffer: AudioBuffer | null;
  height?: number;
  color?: string;
  label?: string;
}

const Waveform: React.FC<WaveformProps> = ({ 
  buffer, 
  height = 100, 
  color = '#6366f1',
  label
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Clear
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    // Background line
    ctx.beginPath();
    ctx.strokeStyle = '#1e293b';
    ctx.moveTo(0, canvas.height / 2);
    ctx.lineTo(canvas.width, canvas.height / 2);
    ctx.stroke();

    if (!buffer) {
        ctx.fillStyle = '#475569';
        ctx.font = '14px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText("No Audio Loaded", canvas.width / 2, canvas.height / 2 + 5);
        return;
    }

    const data = bufferToWaveformData(buffer, canvas.width);
    
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;

    const mid = canvas.height / 2;
    const scale = canvas.height / 2;

    for (let i = 0; i < data.length; i++) {
        const x = i;
        const val = data[i] * scale * 1.5; // Scale up a bit
        
        // Mirror waveform
        ctx.moveTo(x, mid - val);
        ctx.lineTo(x, mid + val);
    }
    ctx.stroke();

  }, [buffer, color, height]);

  return (
    <div className="relative w-full rounded-lg overflow-hidden bg-slate-900 border border-slate-800 shadow-inner">
       {label && (
         <div className="absolute top-2 left-2 text-xs font-bold text-slate-500 bg-slate-950/50 px-2 py-1 rounded">
           {label}
         </div>
       )}
      <canvas 
        ref={canvasRef} 
        width={800} 
        height={height} 
        className="w-full h-full block"
      />
    </div>
  );
};

export default Waveform;