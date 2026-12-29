import { type Piece, type Point, type Value } from './arc-certificate.js';
type Edge = {
    a: number;
    b: number;
    source: Piece;
};
type Face = {
    shell: number | null;
    holes: number[];
};
type Param = (edge: Piece, p: Point) => Value;
export declare function checkJoinedEmbedding(points: Point[], edges: Edge[], walks: number[][], faces: Face[], param: Param): void;
export declare function checkEmbedding(points: Point[], edges: Edge[], walks: number[][], faces: Face[], param: Param): Readonly<{
    components: number;
    halfEdges: number;
    faces: number;
    sections: number;
    visits: number;
    method: 'fan-and-sections';
}> | Readonly<{
    components: number;
    halfEdges: number;
    faces: number;
    sections: number;
    visits: number;
    method: 'fan-and-witnesses';
    witnessColumns: number;
}>;
export {};
