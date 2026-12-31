import type { KJPlanPoint as P } from './plan-tools-topology.js';
export type PlanStroke = {
    id?: string;
    points: P[];
    closed?: boolean;
    radius?: number;
    highlight?: boolean;
    marker?: boolean;
    label?: string;
    accent?: boolean;
    ghost?: boolean;
    holes?: P[][];
};
export type PlanHit = {
    id: string;
    point: P;
    index: number;
    endpoints?: [P, P];
    distance: number;
};
/** The camera is deliberately independent of the ink. Picking the next vertex
 * of a sketch must use the same viewport as the preceding pick. */
export declare function planViewport(canvas: HTMLCanvasElement): {
    world: (x: number, y: number) => P;
    screen: ([x, y]: P) => P;
    draw: (items: PlanStroke[]) => void;
    fit: (items: PlanStroke[], focus?: P) => void;
    hit: (items: PlanStroke[], p: P, allow: (id: string) => boolean, tip?: boolean) => PlanHit | undefined;
    pan: (dx: number, dy: number) => void;
    zoom: (factor: number, x?: number, y?: number) => void;
};
