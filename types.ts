export enum GranularMode {
  RHYTHMIC = 'RHYTHMIC',
  TEXTURE = 'TEXTURE', // Voice/Sound granular
  HIERARCHICAL = 'HIERARCHICAL'
}

export type NoteValue = '1/4' | '1/8' | '1/16' | '1/32';

export interface GranularParams {
  mode: GranularMode;
  bpm: number;
  noteValue: NoteValue;
  textureGrainSizeMs: number; // 10-100ms for texture mode
  totalLengthSeconds: number;
  trackCount: number;
  silenceThreshold: number; // -60dB to -20dB usually
  
  // Hierarchical ranges (min ms, max ms)
  macroRange: [number, number];
  mesoRange: [number, number];
  microRange: [number, number];
}
