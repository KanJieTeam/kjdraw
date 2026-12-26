export declare function arcRadians(degrees: number): number;
export declare function sourceArcDegrees(source: unknown, start: number, end: number): {
    startAngleDegrees?: number;
    endAngleDegrees?: number;
};
export declare function resolveArcDegrees(source: unknown, payload: object, start: number, end: number): {
    startAngleDegrees?: number;
    endAngleDegrees?: number;
};
export declare function exactDegrees(radians: number): number | undefined;
export declare function arcDegrees(radians: number): number;
