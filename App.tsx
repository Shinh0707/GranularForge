import React, { useState, useRef, useEffect } from 'react';
import { Upload, Play, Square, Download, Settings2, Sparkles, Activity, FileAudio, Network } from 'lucide-react';
import Waveform from './Waveform';
import { GranularParams, GranularMode, NoteValue } from './types';
import { decodeAudioFile, removeSilence, generateGranularAudio } from './audioUtils';

// Standard WAV header creation for download
function audioBufferToWav(buffer: AudioBuffer): Blob {
  const numOfChan = buffer.numberOfChannels;
  const length = buffer.length * numOfChan * 2 + 44;
  const bufferArr = new ArrayBuffer(length);
  const view = new DataView(bufferArr);
  const channels = [];
  let sample;
  let offset = 0;
  let pos = 0;

  // write WAVE header
  setUint32(0x46464952); // "RIFF"
  setUint32(length - 8); // file length - 8
  setUint32(0x45564157); // "WAVE"

  setUint32(0x20746d66); // "fmt " chunk
  setUint32(16); // length = 16
  setUint16(1); // PCM (uncompressed)
  setUint16(numOfChan);
  setUint32(buffer.sampleRate);
  setUint32(buffer.sampleRate * 2 * numOfChan); // avg. bytes/sec
  setUint16(numOfChan * 2); // block-align
  setUint16(16); // 16-bit (hardcoded in this example)

  setUint32(0x61746164); // "data" - chunk
  setUint32(length - pos - 4); // chunk length

  for (let i = 0; i < buffer.numberOfChannels; i++)
    channels.push(buffer.getChannelData(i));

  while (pos < buffer.length) {
    for (let i = 0; i < numOfChan; i++) {
      sample = Math.max(-1, Math.min(1, channels[i][pos])); // clamp
      sample = (0.5 + sample < 0 ? sample * 32768 : sample * 32767) | 0; // scale to 16-bit signed int
      view.setInt16(44 + offset, sample, true);
      offset += 2;
    }
    pos++;
  }

  return new Blob([bufferArr], { type: 'audio/wav' });

  function setUint16(data: number) {
    view.setUint16(pos, data, true);
    pos += 2;
  }

  function setUint32(data: number) {
    view.setUint32(pos, data, true);
    pos += 4;
  }
}

export default function App() {
  // --- State ---
  const [params, setParams] = useState<GranularParams>({
    mode: GranularMode.RHYTHMIC,
    bpm: 120,
    noteValue: '1/16',
    textureGrainSizeMs: 50,
    totalLengthSeconds: 10,
    trackCount: 4,
    silenceThreshold: -40,
    macroRange: [800, 1000],
    mesoRange: [200, 400],
    microRange: [10, 100]
  });

  const [originalBuffer, setOriginalBuffer] = useState<AudioBuffer | null>(null);
  const [processedSource, setProcessedSource] = useState<AudioBuffer | null>(null); // After silence removal
  const [resultBuffer, setResultBuffer] = useState<AudioBuffer | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);

  // --- Handlers ---

  useEffect(() => {
    // Initialize AudioContext on first user interaction if needed
    if (!audioContextRef.current) {
      audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
    }
  }, []);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !audioContextRef.current) return;

    try {
      setIsProcessing(true);
      setError(null);
      const decoded = await decodeAudioFile(file, audioContextRef.current);
      setOriginalBuffer(decoded);
      // Immediately run silence removal preview or just keep original
      setProcessedSource(decoded); // Default to original until processed
    } catch (err) {
      console.error(err);
      setError("Failed to decode audio file.");
    } finally {
      setIsProcessing(false);
    }
  };

  const handleGenerate = async () => {
    if (!originalBuffer) {
        setError("Please upload a file first.");
        return;
    }
    setIsProcessing(true);
    setError(null);

    handleStop();

    setTimeout(async () => {
      try {
        const cleanBuffer = removeSilence(originalBuffer, params.silenceThreshold);
        setProcessedSource(cleanBuffer);

        if (cleanBuffer.length < 100) {
            throw new Error("File is too short after silence removal.");
        }

        const output = await generateGranularAudio(cleanBuffer, params);
        setResultBuffer(output);

      } catch (err: any) {
        console.error(err);
        setError(err.message || "Error during generation.");
      } finally {
        setIsProcessing(false);
      }
    }, 50);
  };

  const handlePlay = () => {
    if (!resultBuffer || !audioContextRef.current) return;
    
    if (audioContextRef.current.state === 'suspended') {
      audioContextRef.current.resume();
    }

    handleStop();

    const source = audioContextRef.current.createBufferSource();
    source.buffer = resultBuffer;
    source.connect(audioContextRef.current.destination);
    source.start();
    source.onended = () => setIsPlaying(false);
    
    sourceNodeRef.current = source;
    setIsPlaying(true);
  };

  const handleStop = () => {
    if (sourceNodeRef.current) {
      sourceNodeRef.current.stop();
      sourceNodeRef.current.disconnect();
      sourceNodeRef.current = null;
    }
    setIsPlaying(false);
  };

  const handleDownload = () => {
    if (!resultBuffer) return;
    const blob = audioBufferToWav(resultBuffer);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `granular_${params.mode}_${Date.now()}.wav`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // --- UI Components ---

  return (
    <div className="min-h-screen p-6 md:p-12 font-sans bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-slate-900 via-slate-950 to-slate-950">
      <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8">
        
        {/* Header */}
        <div className="lg:col-span-12 flex items-center justify-between mb-4">
          <div>
            <h1 className="text-4xl font-black text-transparent bg-clip-text bg-gradient-to-r from-indigo-400 to-cyan-400 tracking-tight flex items-center gap-3">
              <Sparkles className="w-8 h-8 text-cyan-400" />
              Granular Forge
            </h1>
            <p className="text-slate-500 mt-2">Advanced Granular Synthesis Engine</p>
          </div>
          <div className="hidden md:block">
            <span className="px-3 py-1 rounded-full bg-slate-900 border border-slate-800 text-xs font-mono text-slate-400">
               v1.1.0
            </span>
          </div>
        </div>

        {/* Sidebar Controls */}
        <div className="lg:col-span-4 space-y-6">
          
          {/* File Input */}
          <div className="bg-slate-900/50 backdrop-blur border border-slate-800 p-6 rounded-2xl shadow-xl">
             <label className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed border-slate-700 rounded-xl cursor-pointer hover:border-indigo-500 hover:bg-slate-800/50 transition-all group">
                <div className="flex flex-col items-center justify-center pt-5 pb-6">
                    <Upload className="w-8 h-8 mb-3 text-slate-500 group-hover:text-indigo-400 transition-colors" />
                    <p className="mb-2 text-sm text-slate-400"><span className="font-semibold text-slate-200">Click to upload</span> audio</p>
                    <p className="text-xs text-slate-600">WAV, MP3, AIFF</p>
                </div>
                <input type="file" className="hidden" accept="audio/*" onChange={handleFileUpload} />
            </label>
             {originalBuffer && (
                <div className="mt-4 flex items-center gap-2 text-xs text-emerald-400 font-mono">
                    <FileAudio className="w-4 h-4" />
                    Loaded: {originalBuffer.duration.toFixed(2)}s | {originalBuffer.numberOfChannels}ch
                </div>
             )}
          </div>

          {/* Parameters */}
          <div className="bg-slate-900/50 backdrop-blur border border-slate-800 p-6 rounded-2xl shadow-xl space-y-6">
             <div className="flex items-center gap-2 text-slate-200 font-semibold border-b border-slate-800 pb-2">
                <Settings2 className="w-5 h-5" />
                Synthesis Parameters
             </div>

             {/* Mode Selection */}
             <div className="grid grid-cols-3 gap-1 p-1 bg-slate-950 rounded-lg">
                {[
                  { m: GranularMode.RHYTHMIC, label: 'Rhythmic' },
                  { m: GranularMode.TEXTURE, label: 'Texture' },
                  { m: GranularMode.HIERARCHICAL, label: 'Hierarchy' }
                ].map((opt) => (
                  <button 
                    key={opt.m}
                    onClick={() => setParams(p => ({ ...p, mode: opt.m }))}
                    className={`py-2 text-[10px] sm:text-xs font-medium rounded-md transition-all ${params.mode === opt.m ? 'bg-indigo-600 text-white shadow-lg' : 'text-slate-500 hover:text-slate-300'}`}
                  >
                      {opt.label}
                  </button>
                ))}
             </div>

             {/* Mode Specific Controls */}
             {params.mode === GranularMode.RHYTHMIC && (
                <>
                  <div>
                    <label className="text-xs text-slate-400 uppercase font-bold tracking-wider">BPM: {params.bpm}</label>
                    <input 
                      type="range" min="60" max="200" value={params.bpm} 
                      onChange={(e) => setParams(p => ({...p, bpm: Number(e.target.value)}))}
                      className="w-full mt-2 h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                    />
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {['1/4', '1/8', '1/16', '1/32'].map((val) => (
                         <button 
                            key={val}
                            onClick={() => setParams(p => ({...p, noteValue: val as NoteValue}))}
                            className={`px-2 py-1 text-xs font-mono rounded border ${params.noteValue === val ? 'border-indigo-500 bg-indigo-500/20 text-indigo-300' : 'border-slate-700 text-slate-500 hover:border-slate-600'}`}
                        >
                            {val}
                        </button>
                    ))}
                  </div>
                </>
             )}

             {params.mode === GranularMode.TEXTURE && (
                <div>
                   <label className="text-xs text-slate-400 uppercase font-bold tracking-wider">Grain Size: {params.textureGrainSizeMs} ms</label>
                   <input 
                      type="range" min="10" max="100" value={params.textureGrainSizeMs} 
                      onChange={(e) => setParams(p => ({...p, textureGrainSizeMs: Number(e.target.value)}))}
                      className="w-full mt-2 h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                    />
                </div>
             )}

             {params.mode === GranularMode.HIERARCHICAL && (
               <div className="space-y-4">
                 <div>
                    <div className="flex justify-between text-xs text-slate-400 uppercase font-bold tracking-wider mb-1">
                      <span>Macro</span>
                      <span className="text-indigo-400">{params.macroRange[0]}-{params.macroRange[1]}ms</span>
                    </div>
                    <input 
                      type="range" min="500" max="2000" value={params.macroRange[1]}
                      onChange={(e) => setParams(p => ({...p, macroRange: [p.macroRange[0], Number(e.target.value)]}))} 
                      className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                    />
                 </div>
                 <div>
                    <div className="flex justify-between text-xs text-slate-400 uppercase font-bold tracking-wider mb-1">
                      <span>Meso</span>
                      <span className="text-indigo-400">{params.mesoRange[0]}-{params.mesoRange[1]}ms</span>
                    </div>
                    <input 
                      type="range" min="100" max="800" value={params.mesoRange[1]}
                      onChange={(e) => setParams(p => ({...p, mesoRange: [p.mesoRange[0], Number(e.target.value)]}))} 
                      className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                    />
                 </div>
                 <div>
                    <div className="flex justify-between text-xs text-slate-400 uppercase font-bold tracking-wider mb-1">
                      <span>Micro</span>
                      <span className="text-indigo-400">{params.microRange[0]}-{params.microRange[1]}ms</span>
                    </div>
                    <input 
                      type="range" min="5" max="200" value={params.microRange[1]}
                      onChange={(e) => setParams(p => ({...p, microRange: [p.microRange[0], Number(e.target.value)]}))} 
                      className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                    />
                 </div>
                 <div className="text-[10px] text-slate-500 bg-slate-950 p-2 rounded border border-slate-800">
                    <span className="text-indigo-400">Random Walk:</span> Steps between Parent, Child, Sibling, Self based on current grain level.
                 </div>
               </div>
             )}

             {/* Common Controls */}
             <div>
                <label className="text-xs text-slate-400 uppercase font-bold tracking-wider">Total Length: {params.totalLengthSeconds}s</label>
                <input 
                  type="range" min="2" max="30" step="1" value={params.totalLengthSeconds} 
                  onChange={(e) => setParams(p => ({...p, totalLengthSeconds: Number(e.target.value)}))}
                  className="w-full mt-2 h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-emerald-500"
                />
             </div>
             
             <div>
                <label className="text-xs text-slate-400 uppercase font-bold tracking-wider">Layers/Tracks: {params.trackCount}</label>
                <input 
                  type="range" min="1" max="8" step="1" value={params.trackCount} 
                  onChange={(e) => setParams(p => ({...p, trackCount: Number(e.target.value)}))}
                  className="w-full mt-2 h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-pink-500"
                />
             </div>

             <div className="pt-4">
                 <button 
                    onClick={handleGenerate}
                    disabled={isProcessing || !originalBuffer}
                    className={`w-full py-4 rounded-xl font-bold text-white shadow-xl transition-all flex items-center justify-center gap-2
                        ${isProcessing || !originalBuffer 
                            ? 'bg-slate-800 text-slate-500 cursor-not-allowed' 
                            : 'bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 hover:shadow-indigo-500/25 active:scale-95'
                        }
                    `}
                 >
                    {isProcessing ? (
                        <span className="animate-pulse">Processing...</span>
                    ) : (
                        <>
                           <Activity className="w-5 h-5" /> Generate Audio
                        </>
                    )}
                 </button>
             </div>
             {error && <p className="text-red-400 text-xs text-center">{error}</p>}
          </div>
        </div>

        {/* Visualizer Area */}
        <div className="lg:col-span-8 space-y-6">
            
            {/* Source Waveform */}
            <div className="bg-slate-900/50 backdrop-blur border border-slate-800 p-6 rounded-2xl shadow-xl">
                 <h2 className="text-slate-400 text-sm font-semibold mb-4 flex justify-between">
                    <span>Source Signal</span>
                    {processedSource && (
                       <span className="text-xs text-emerald-500 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                          Silence Removed
                       </span>
                    )}
                 </h2>
                 <Waveform buffer={processedSource || originalBuffer} height={120} color="#6366f1" label="Input" />
            </div>

            {/* Result Waveform & Player */}
            <div className="bg-slate-900/50 backdrop-blur border border-slate-800 p-6 rounded-2xl shadow-xl flex flex-col h-[400px]">
                 <div className="flex justify-between items-center mb-4">
                     <h2 className="text-slate-400 text-sm font-semibold">Granular Output</h2>
                     <div className="flex gap-2">
                         {!isPlaying ? (
                             <button 
                                onClick={handlePlay} 
                                disabled={!resultBuffer}
                                className="w-10 h-10 flex items-center justify-center rounded-full bg-emerald-500 text-white hover:bg-emerald-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                             >
                                <Play className="w-5 h-5 ml-0.5" fill="currentColor" />
                             </button>
                         ) : (
                             <button 
                                onClick={handleStop}
                                className="w-10 h-10 flex items-center justify-center rounded-full bg-red-500 text-white hover:bg-red-400 transition-colors"
                             >
                                <Square className="w-4 h-4" fill="currentColor" />
                             </button>
                         )}
                         
                         <button 
                            onClick={handleDownload}
                            disabled={!resultBuffer}
                            className="w-10 h-10 flex items-center justify-center rounded-full bg-slate-700 text-slate-300 hover:bg-slate-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                         >
                            <Download className="w-5 h-5" />
                         </button>
                     </div>
                 </div>
                 
                 <div className="flex-1 bg-slate-950 rounded-lg border border-slate-800 relative p-4 flex flex-col justify-center">
                    {resultBuffer ? (
                        <Waveform buffer={resultBuffer} height={250} color="#d946ef" label="Output" />
                    ) : (
                        <div className="flex flex-col items-center justify-center h-full text-slate-600">
                            <Activity className="w-12 h-12 mb-4 opacity-20" />
                            <p>Generate audio to see result</p>
                        </div>
                    )}
                 </div>
            </div>

            {/* Info Panel */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                 <InfoCard label="Mode" value={
                    params.mode === GranularMode.RHYTHMIC ? 'Rhythmic' : 
                    params.mode === GranularMode.TEXTURE ? 'Texture' : 'Hierarchy'
                 } />
                 
                 <InfoCard label="Config" value={
                     params.mode === GranularMode.RHYTHMIC 
                     ? `${params.noteValue} @ ${params.bpm}`
                     : params.mode === GranularMode.TEXTURE 
                     ? `${params.textureGrainSizeMs} ms`
                     : `3-Level Tree`
                 } />
                 <InfoCard label="Density" value={`${params.trackCount} Tracks`} />
                 <InfoCard label="Duration" value={`${params.totalLengthSeconds}s`} />
            </div>

        </div>
      </div>
    </div>
  );
}

const InfoCard = ({ label, value }: { label: string, value: string }) => (
    <div className="bg-slate-900/80 border border-slate-800 p-3 rounded-xl">
        <div className="text-slate-500 text-[10px] uppercase font-bold tracking-wider mb-1">{label}</div>
        <div className="text-slate-200 font-mono text-sm">{value}</div>
    </div>
);
