export type Letter = string;
export type Prediction = { letter: string; confidence: number; target_probability?: number; top3?: Array<{ letter: string; confidence: number }> };
export type Screen = 'curriculum' | 'challenge' | 'profile' | 'login';
export type DrillStatus = 'idle' | 'loading' | 'running' | 'waiting' | 'holding' | 'accepted' | 'passed' | 'failed';
