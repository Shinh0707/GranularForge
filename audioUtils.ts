import { GranularParams, GranularMode } from '../types';

// Utility to decode uploaded file
export const decodeAudioFile = async (file: File, context: AudioContext): Promise<AudioBuffer> => {
  const arrayBuffer = await file.arrayBuffer();
  return await context.decodeAudioData(arrayBuffer);
};

// Remove silence from AudioBuffer
export const removeSilence = (
  buffer: AudioBuffer,
  thresholdDb: number = -40,
  minDurationSec: number = 0.05
): AudioBuffer => {
  const rawData = buffer.getChannelData(0); // Analyze mono or first channel for silence detection
  const threshold = Math.pow(10, thresholdDb / 20);
  const sampleRate = buffer.sampleRate;
  
  const activeRegions: { start: number; end: number }[] = [];
  let isSilent = true;
  let start = 0;

  // Simple gate algorithm
  for (let i = 0; i < rawData.length; i++) {
    const amplitude = Math.abs(rawData[i]);
    
    if (amplitude > threshold) {
      if (isSilent) {
        start = i;
        isSilent = false;
      }
    } else {
      if (!isSilent) {
        // Only keep if region is long enough
        if (i - start > minDurationSec * sampleRate) {
          activeRegions.push({ start, end: i });
        }
        isSilent = true;
      }
    }
  }
  // Handle case where file ends loud
  if (!isSilent) {
     activeRegions.push({ start, end: rawData.length });
  }

  // Calculate new length
  const totalLength = activeRegions.reduce((acc, region) => acc + (region.end - region.start), 0);
  
  if (totalLength === 0) return buffer; // Return original if everything is silent (avoid crash)

  const newBuffer = new AudioBuffer({
    length: totalLength,
    numberOfChannels: buffer.numberOfChannels,
    sampleRate: buffer.sampleRate,
  });

  // Copy data for all channels
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const originalChannelData = buffer.getChannelData(channel);
    const newChannelData = newBuffer.getChannelData(channel);
    let writePtr = 0;

    for (const region of activeRegions) {
      const regionLength = region.end - region.start;
      const segment = originalChannelData.subarray(region.start, region.end);
      newChannelData.set(segment, writePtr);
      writePtr += regionLength;
    }
  }

  return newBuffer;
};

// Calculate length of 1 "Beat" or Grain based on mode
export const calculateGrainDuration = (params: GranularParams): number => {
  if (params.mode === GranularMode.TEXTURE) {
    return params.textureGrainSizeMs / 1000;
  }
  
  // Rhythmic calculation
  const secondsPerBeat = 60 / params.bpm;
  let multiplier = 1;
  switch (params.noteValue) {
    case '1/4': multiplier = 1; break;
    case '1/8': multiplier = 0.5; break;
    case '1/16': multiplier = 0.25; break;
    case '1/32': multiplier = 0.125; break;
  }
  return secondsPerBeat * multiplier;
};

// Create Hann Window
const getHannWindow = (length: number): Float32Array => {
  const window = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    window[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (length - 1)));
  }
  return window;
};

// --- Hierarchical Logic ---

interface HierarchyNode {
  id: string;
  level: 'MACRO' | 'MESO' | 'MICRO';
  buffer: AudioBuffer;
  parent: HierarchyNode | null;
  children: HierarchyNode[];
  prev: HierarchyNode | null;
  next: HierarchyNode | null;
}

const randomRange = (min: number, max: number) => Math.random() * (max - min) + min;

// Helper to create a windowed buffer
const createWindowedBuffer = (source: AudioBuffer, start: number, length: number): AudioBuffer => {
  const ctx = new OfflineAudioContext(source.numberOfChannels, length, source.sampleRate); // Just for structure
  const buffer = new AudioBuffer({
    length: length,
    numberOfChannels: source.numberOfChannels,
    sampleRate: source.sampleRate
  });
  
  const window = getHannWindow(length);

  for (let ch = 0; ch < source.numberOfChannels; ch++) {
    const srcData = source.getChannelData(ch);
    const destData = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      const val = srcData[Math.min(start + i, source.length - 1)] || 0;
      destData[i] = val * window[i];
    }
  }
  return buffer;
};

const buildHierarchy = (sourceBuffer: AudioBuffer, params: GranularParams): HierarchyNode[] => {
  const nodes: HierarchyNode[] = [];
  const sr = sourceBuffer.sampleRate;
  
  // Helper to add nodes
  const createNode = (
      level: HierarchyNode['level'], 
      start: number, 
      durationMs: number, 
      parent: HierarchyNode | null
  ): HierarchyNode => {
    const length = Math.floor((durationMs / 1000) * sr);
    // Ensure we don't go out of bounds
    const safeLength = Math.min(length, sourceBuffer.length - start);
    
    const node: HierarchyNode = {
      id: Math.random().toString(36).substr(2, 9),
      level,
      buffer: createWindowedBuffer(sourceBuffer, start, safeLength),
      parent,
      children: [],
      prev: null,
      next: null
    };
    return node;
  };

  let ptr = 0;
  let lastMacro: HierarchyNode | null = null;

  // 1. Build Macros
  while (ptr < sourceBuffer.length) {
    const dur = randomRange(params.macroRange[0], params.macroRange[1]);
    const macroNode = createNode('MACRO', ptr, dur, null);
    
    if (lastMacro) {
      lastMacro.next = macroNode;
      macroNode.prev = lastMacro;
    }
    lastMacro = macroNode;
    nodes.push(macroNode);

    // 2. Build Mesos inside Macro
    let ptrMeso = 0; // Relative to Macro start
    const macroLenSamples = macroNode.buffer.length;
    let lastMeso: HierarchyNode | null = null;

    while (ptrMeso < macroLenSamples) {
       const durMeso = randomRange(params.mesoRange[0], params.mesoRange[1]);
       // Absolute start for data extraction context
       const absStartMeso = ptr + ptrMeso;
       
       // Stop if we exceed parent
       if (ptrMeso >= macroLenSamples) break;

       // Adjust duration to not exceed parent
       // (Though granular usually allows overlapping/loose boundaries, we'll strict clip for hierarchy structure)
       const mesoNode = createNode('MESO', absStartMeso, durMeso, macroNode);
       macroNode.children.push(mesoNode);

       if (lastMeso) {
         lastMeso.next = mesoNode;
         mesoNode.prev = lastMeso;
       }
       lastMeso = mesoNode;
       nodes.push(mesoNode);

       // 3. Build Micros inside Meso
       let ptrMicro = 0;
       const mesoLenSamples = mesoNode.buffer.length;
       let lastMicro: HierarchyNode | null = null;

       while (ptrMicro < mesoLenSamples) {
          const durMicro = randomRange(params.microRange[0], params.microRange[1]);
          const absStartMicro = absStartMeso + ptrMicro;
          
          if (ptrMicro >= mesoLenSamples) break;

          const microNode = createNode('MICRO', absStartMicro, durMicro, mesoNode);
          mesoNode.children.push(microNode);

          if (lastMicro) {
            lastMicro.next = microNode;
            microNode.prev = lastMicro;
          }
          lastMicro = microNode;
          nodes.push(microNode);

          ptrMicro += microNode.buffer.length;
       }
       ptrMeso += mesoNode.buffer.length;
    }
    ptr += macroNode.buffer.length;
  }
  
  return nodes;
};

const generateHierarchicalGranular = async (
  sourceBuffer: AudioBuffer,
  params: GranularParams
): Promise<AudioBuffer> => {
  const nodes = buildHierarchy(sourceBuffer, params);
  
  if (nodes.length === 0) return sourceBuffer;

  const offlineCtx = new OfflineAudioContext(
    sourceBuffer.numberOfChannels,
    params.totalLengthSeconds * sourceBuffer.sampleRate,
    sourceBuffer.sampleRate
  );

  for (let track = 0; track < params.trackCount; track++) {
    // Pick random start node
    let currentNode = nodes[Math.floor(Math.random() * nodes.length)];
    let time = 0;
    
    while (time < params.totalLengthSeconds) {
      // Play current grain
      const source = offlineCtx.createBufferSource();
      source.buffer = currentNode.buffer;
      
      const gain = offlineCtx.createGain();
      gain.gain.value = 1 / Math.sqrt(params.trackCount);
      
      source.connect(gain);
      gain.connect(offlineCtx.destination);
      source.start(time);
      
      const duration = currentNode.buffer.duration;
      time += duration; // Step by grain duration

      // Decision Logic for next grain
      const choices: HierarchyNode[] = [currentNode]; // Self
      if (currentNode.parent) choices.push(currentNode.parent); // Parent
      if (currentNode.children.length > 0) {
        // Random Child
        choices.push(currentNode.children[Math.floor(Math.random() * currentNode.children.length)]);
      }
      if (currentNode.next) choices.push(currentNode.next); // Next Sibling
      if (currentNode.prev) choices.push(currentNode.prev); // Prev Sibling

      currentNode = choices[Math.floor(Math.random() * choices.length)];
    }
  }

  return await offlineCtx.startRendering();
};

// --- End Hierarchical Logic ---

// The Main Generation Algorithm
export const generateGranularAudio = async (
  sourceBuffer: AudioBuffer,
  params: GranularParams
): Promise<AudioBuffer> => {
  
  if (params.mode === GranularMode.HIERARCHICAL) {
    return generateHierarchicalGranular(sourceBuffer, params);
  }

  const grainDuration = calculateGrainDuration(params);
  const grainLengthSamples = Math.floor(grainDuration * sourceBuffer.sampleRate);
  
  const numberOfGrains = Math.ceil((params.totalLengthSeconds / grainDuration) * 2);
  
  const grainPool: AudioBuffer[] = [];
  const hannWindow = getHannWindow(grainLengthSamples);

  for (let i = 0; i < numberOfGrains; i++) {
    const maxStart = Math.max(0, sourceBuffer.length - grainLengthSamples);
    const startSample = Math.floor(Math.random() * maxStart);
    
    const grain = new AudioBuffer({
      length: grainLengthSamples,
      numberOfChannels: sourceBuffer.numberOfChannels,
      sampleRate: sourceBuffer.sampleRate
    });

    for (let ch = 0; ch < sourceBuffer.numberOfChannels; ch++) {
      const srcData = sourceBuffer.getChannelData(ch);
      const destData = grain.getChannelData(ch);
      
      for (let j = 0; j < grainLengthSamples; j++) {
        const val = srcData[startSample + j] || 0;
        destData[j] = val * hannWindow[j];
      }
    }
    grainPool.push(grain);
  }

  const offlineCtx = new OfflineAudioContext(
    sourceBuffer.numberOfChannels,
    params.totalLengthSeconds * sourceBuffer.sampleRate,
    sourceBuffer.sampleRate
  );

  const steps = Math.ceil(params.totalLengthSeconds / grainDuration);

  for (let track = 0; track < params.trackCount; track++) {
    for (let step = 0; step < steps; step++) {
      const startTime = step * grainDuration;
      
      const randomGrainIndex = Math.floor(Math.random() * grainPool.length);
      const selectedGrain = grainPool[randomGrainIndex];

      const sourceNode = offlineCtx.createBufferSource();
      sourceNode.buffer = selectedGrain;
      
      const gainNode = offlineCtx.createGain();
      gainNode.gain.value = 1 / Math.sqrt(params.trackCount);
      
      sourceNode.connect(gainNode);
      gainNode.connect(offlineCtx.destination);
      
      sourceNode.start(startTime);
    }
  }

  return await offlineCtx.startRendering();
};

export const bufferToWaveformData = (buffer: AudioBuffer, samples = 1000): number[] => {
    const rawData = buffer.getChannelData(0);
    const blockSize = Math.floor(rawData.length / samples);
    const waveform = [];
    for (let i = 0; i < samples; i++) {
        let sum = 0;
        for (let j = 0; j < blockSize; j++) {
             sum += Math.abs(rawData[i * blockSize + j]);
        }
        waveform.push(sum / blockSize);
    }
    return waveform;
}
