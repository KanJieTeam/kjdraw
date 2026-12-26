import type { AffineMatrix3Input } from './matrix3.js';
type Payload = Record<string, unknown>;
export declare function withArcTips(entity: {
    type: string;
    payload: Readonly<Payload>;
    source?: unknown;
}, inPlace?: AffineMatrix3Input): Readonly<Payload>;
export declare function retireArcTips(previous: Payload, updated: Payload): void;
export declare function transformArcTips(p: Payload, result: Payload, matrix: AffineMatrix3Input, transformAngle: (matrix: AffineMatrix3Input, angle: unknown) => number): Payload;
export {};
