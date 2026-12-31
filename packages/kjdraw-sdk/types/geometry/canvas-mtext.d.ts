import { layoutCadMText } from './text-layout.js';
type Data = Readonly<Record<string, unknown>>;
type Measure = (value: string, height: number, family: string, fontStyle?: string) => number;
type Style = {
    family: string;
    fontStyle: string;
    height: number;
    stretch: number;
    tracking: number;
    color?: number;
    underline?: boolean;
    align: number;
};
type Positioned = {
    text: string;
    family: string;
    left: number;
    width: number;
    format?: Style;
    offset?: number;
    bar?: {
        left: number;
        width: number;
        offset: number;
    };
};
type Plain = ReturnType<typeof layoutCadMText>;
type Layout = Omit<Plain, 'lines'> & {
    lines: Array<Omit<Plain['lines'][number], 'runs'> & {
        runs: Positioned[];
    }>;
    approximations?: readonly string[];
};
export declare function layoutCanvasMText(payload: Data, style?: Data, measure?: Measure): Layout;
export {};
