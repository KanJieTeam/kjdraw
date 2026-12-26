import type { AffineMatrix3 } from './matrix3.js';
import { type Point2Input } from './vector2.js';
type Payload = Record<string, unknown>;
type Source = {
    type: string;
    handle: string;
    payload: Readonly<Payload>;
};
export declare function lineReflection(start: Point2Input, end: Point2Input): {
    matrix: AffineMatrix3;
    place: (source: Source, result: Payload) => void;
};
export {};
