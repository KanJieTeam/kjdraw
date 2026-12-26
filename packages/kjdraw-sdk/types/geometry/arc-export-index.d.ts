export type XY = readonly number[];
export type Primitive = {
    center: XY;
    radius: number;
    arc?: ExportCurve;
} | {
    a: XY;
    b: XY;
    bulge: number;
};
export type ExportCurve = {
    type: string;
    handle: string;
    ownerId?: string | null;
    source?: unknown;
    payload?: {
        center?: XY;
        radius?: number;
        normal?: XY;
        startAngle?: number;
        endAngle?: number;
        startAngleDegrees?: number;
        endAngleDegrees?: number;
        clockwise?: boolean;
        start?: XY;
        end?: XY;
        vertices?: readonly (XY | {
            point: XY;
            bulge?: number;
        })[];
        closed?: boolean;
    };
};
type Box = {
    left: number;
    right: number;
    low: number;
    high: number;
};
/** Broad phase for native XY supports. Concentric circles are either
 * disjoint or already handled by the shared-support endpoint planner. */
export declare function arcExportIndex(entities: readonly ExportCurve[]): (target: ExportCurve) => Primitive[];
/** Reject only supports strictly separated from the entire endpoint motion.
 * The unit box encloses the swept tip, including both endpoint positions. */
export declare function mayMeetTip(other: Primitive, target: ExportCurve, unit: Box): boolean;
export {};
