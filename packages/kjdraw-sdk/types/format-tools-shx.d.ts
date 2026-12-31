type Point = [number, number];
type Style = Readonly<Record<string, unknown>>;
export declare function inspectShxFont(filename: string, input: ArrayBuffer | Uint8Array): {
    name: string;
    capHeight: number;
    glyphCount: number;
    unicode: boolean;
    sample: number;
    paths: Point[][];
};
export declare function registerShxFont(filename: string, input: ArrayBuffer | Uint8Array): {
    name: string;
    capHeight: number;
    glyphCount: number;
    unicode: boolean;
};
export declare function unregisterShxFont(filename: string): boolean;
export declare function shxTextPaths(style: Style, text: string, height: number, measureOnly?: boolean): {
    paths: Point[][];
    advance: number;
} | null;
export declare function measureShxText(style: Style, text: string, height: number): number | null;
export declare function drawShxText(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, style: Style, text: string, x: number, y: number, pixelHeight: number): boolean;
export {};
