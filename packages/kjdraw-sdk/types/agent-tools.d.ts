import { type KJDrawSDK } from './sdk.js';
import type { KJDocument } from './document.js';
export { registerPlateAgent } from './agent-plate.js';
import { type KJDrawingContextOptions } from './drawing-context.js';
import type { KJHatchPatternCatalog } from './hatch-pattern-catalog.js';
export type { KJNativeCurveQueryOptions, KJNativeCurveNeighborhoodOptions, KJNativeCurveBoundsPage, KJNativeCurveNeighborhoodPage } from './agent-native-geometry-query.js';
import { type KJAgentRoadDrawingInput } from './agent-road-drawing.js';
import { type KJRestoredRoadDrawingRecipe } from './road-drawing-recipe.js';
import { type KJAgentInputAssetDescriptor, type KJAgentInputAssetReference } from './input-assets.js';
export { KJDRAW_ROAD_INPUT_ASSET_SCHEMA } from './input-assets.js';
export type { KJAgentInputAssetDescriptor, KJAgentInputAssetReference, KJAgentInputAssetRegistration } from './input-assets.js';
export type KJAgentRoadDrawingFromAssetInput = Pick<KJAgentRoadDrawingInput, 'expectedRevision' | 'units' | 'drawingId' | 'title' | 'profileScale' | 'sectionScale' | 'textHeight' | 'sectionColumns' | 'precision'> & KJAgentInputAssetReference;
import type { ReadonlyDeep } from './utils.js';
export type { KJAgentRoadRevisionInput, KJAgentRoadRevisionProposal } from './agent-road-revision.js';
export type { KJAgentRoadDrawingInput } from './agent-road-drawing.js';
import { type KJAgentAnnotationInput } from './agent-annotations.js';
import { type KJAgentCompactDrawingInput } from './agent-drawing-compact.js';
import { type KJRectangularDrawingPattern } from './agent-drawing-patterns.js';
import { type KJDrawingValidationPointReference } from './drawing-validation.js';
import { type KJAgentTaskCapabilityLock } from './agent-tasks.js';
import type { KJAgentCapabilityRegistry } from './agent-capabilities.js';
export type { KJAgentTopologyQuery } from './agent-topology-context.js';
export type { KJEraseImpact, KJEraseImpactBlocker, KJEraseImpactQuery } from './erase-impact.js';
import { type KJGeologyColumnInput } from './geology-engineering.js';
export type { KJAgentDrawingInput, KJAgentPoint } from './agent-drawing.js';
export type { KJAgentCompactDrawingInput } from './agent-drawing-compact.js';
export type { KJAgentGeometryPreview, KJAgentPreviewEntity } from './agent-preview.js';
export interface KJAgentGeologyColumnKnowledgeBinding {
    pack: unknown;
    sha256: string;
}
export interface KJAgentGeologySectionKnowledgeBinding {
    pack: unknown;
    sha256: string;
}
/** Explicit trusted-caller policy; never inferred from a prompt or drawing facts. */
export type KJAgentToolProfile = 'full' | 'geology-scalars-v1';
export interface KJAgentToolSessionOptions {
    /** Default full preserves the existing general API. A profile narrows actual calls, not just advertised schemas. */
    toolProfile?: KJAgentToolProfile;
    geologyColumnKnowledge?: KJAgentGeologyColumnKnowledgeBinding;
    geologySectionKnowledge?: KJAgentGeologySectionKnowledgeBinding;
    /** Constructor-only additional host catalogs. Never fetched or model registered. */
    hatchPatternCatalogs?: readonly ReadonlyDeep<KJHatchPatternCatalog>[];
}
export type KJAgentGeologyScalarRevisionUpdate = Partial<Pick<KJGeologyColumnInput['hole'], typeof geologyScalarRevisionHoleFields[number]>> & {
    holeId: string;
    clearFields?: ('initialWaterDepth' | 'stableWaterDepth')[];
};
/** Native scalar facts only; missing values remain absent and are never inferred. */
export interface KJAgentGeologyScalarRevisionInput {
    expectedRevision: number;
    units: 'millimeter';
    drawingId: string;
    updates: KJAgentGeologyScalarRevisionUpdate[];
}
/** Fixed scope: native reads/checks, scalar proposals, real history, and explicit manual MOVE/TEXTEDIT.
 * This does not prove a particular source drawing was read in the current model run.
 * Host approval is not a tool; general source replacement and creation are not in this profile.
 */
export declare const KJDRAW_GEOLOGY_SCALAR_TOOL_NAMES: readonly string[];
export interface KJAgentPatternDrawingInput extends KJAgentCompactDrawingInput {
    arrays: (KJRectangularDrawingPattern & {
        sources: string[];
    })[];
    polarArrays?: {
        sources: string[];
        center: {
            x: number;
            y: number;
        };
        count: number;
        angleDegrees: number;
    }[];
}
/** One reviewed batch of geometry, notes and kernel-measured native dimensions. */
export interface KJAgentAnnotatedDrawingInput extends KJAgentPatternDrawingInput {
    styles: {
        name: string;
        sources: string[];
        pattern: number[];
        color: number;
        lineweight: number;
    }[];
    texts: KJAgentAnnotationInput['texts'];
    leaders?: NonNullable<KJAgentAnnotationInput['leaders']>;
    alignedDimensions: Omit<Extract<KJAgentAnnotationInput['dimensions'][number], {
        type: 'ALIGNED';
    }>, 'type'>[];
    rotatedDimensions: Omit<Extract<KJAgentAnnotationInput['dimensions'][number], {
        type: 'ROTATED';
    }>, 'type'>[];
    radiusDimensions: Omit<Extract<KJAgentAnnotationInput['dimensions'][number], {
        type: 'RADIUS' | 'DIAMETER';
    }>, 'type'>[];
    diameterDimensions: Omit<Extract<KJAgentAnnotationInput['dimensions'][number], {
        type: 'RADIUS' | 'DIAMETER';
    }>, 'type'>[];
    /** Optional for existing callers. Position selects the native angular arc sector. */
    angularDimensions?: Omit<Extract<KJAgentAnnotationInput['dimensions'][number], {
        type: 'ANGULAR_3_POINT';
    }>, 'type'>[];
}
/** Optional full-session structural creation groups. Explicit geometry and existing layers only. */
export interface KJAgentStructuralCreationsInput {
    lines?: {
        start: {
            x: number;
            y: number;
        };
        end: {
            x: number;
            y: number;
        };
        layerId: string;
    }[];
    polylines?: {
        vertices: {
            x: number;
            y: number;
        }[];
        closed: boolean;
        layerId: string;
    }[];
    hatches?: {
        loops: {
            vertices: {
                x: number;
                y: number;
            }[];
        }[];
        patternId: string;
        patternScale: number;
        patternAngleDegrees: number;
        layerId: string;
    }[];
    texts?: {
        text: string;
        position: {
            x: number;
            y: number;
        };
        height: number;
        rotationDegrees: number;
        layerId: string;
    }[];
}
export interface KJAgentDrawingQuery {
    expectedRevision: number;
    filters: Pick<KJDrawingContextOptions, 'ids' | 'types' | 'layerIds' | 'spaceId' | 'includeHidden' | 'bounds'>;
    offset: number;
    layerOffset: number;
    limit: number;
    maxLayers: number;
    maxBytes: number;
}
export interface KJAgentLayoutQuery {
    expectedRevision: number;
    offset: number;
    limit: number;
    maxBytes: number;
}
export interface KJAgentGeometryValidationInput {
    expectedRevision: number;
    units: string;
    lineLengths: {
        id: string;
        objectId: string;
        expected: number;
        tolerance: number;
    }[];
    circleRadii: {
        id: string;
        objectId: string;
        expected: number;
        tolerance: number;
    }[];
    ellipseMajorRadii?: {
        id: string;
        objectId: string;
        expected: number;
        tolerance: number;
    }[];
    ellipseMinorRadii?: {
        id: string;
        objectId: string;
        expected: number;
        tolerance: number;
    }[];
    splineLengths?: {
        id: string;
        objectId: string;
        expected: number;
        tolerance: number;
    }[];
    dimensionMeasurements?: {
        id: string;
        objectId: string;
        expected: number;
        tolerance: number;
    }[];
    hatchAreas?: {
        id: string;
        objectId: string;
        expected: number;
        tolerance: number;
    }[];
    pointDistances: {
        id: string;
        from: KJDrawingValidationPointReference;
        to: KJDrawingValidationPointReference;
        expected: number;
        tolerance: number;
    }[];
    polylineClosures: {
        id: string;
        objectId: string;
        expected: boolean;
    }[];
    polylineVertexCounts?: {
        id: string;
        objectId: string;
        expected: number;
    }[];
    hatchLoopCounts?: {
        id: string;
        objectId: string;
        expected: number;
    }[];
    polylineSegmentBulges?: {
        id: string;
        objectId: string;
        segmentIndex: number;
        expected: number;
        tolerance: number;
    }[];
}
export interface KJAgentToolSchema {
    readonly type: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean' | 'null';
    readonly description?: string;
    readonly properties?: Readonly<Record<string, KJAgentToolSchema>>;
    readonly required?: readonly string[];
    readonly additionalProperties?: false | KJAgentToolSchema;
    readonly propertyNames?: KJAgentToolSchema;
    readonly maxProperties?: number;
    readonly items?: KJAgentToolSchema;
    readonly minimum?: number;
    readonly maximum?: number;
    readonly exclusiveMinimum?: number;
    readonly minItems?: number;
    readonly maxItems?: number;
    readonly minLength?: number;
    readonly maxLength?: number;
    readonly pattern?: string;
    readonly enum?: readonly (string | number)[];
}
export interface KJAgentToolDefinition {
    readonly name: string;
    readonly description: string;
    /** JSON Schema; provider adapters must preserve validation semantics. */
    readonly inputSchema: KJAgentToolSchema;
    readonly effect: 'read' | 'propose';
}
export interface KJAgentTaskProposalBinding {
    taskId: string;
    taskVersion: number;
    taskStatus: 'running';
    documentRevision: number;
    units: string;
    scopeSha256: string;
    toolApiVersion: string;
    toolNames: string[];
    toolContractHash: string;
    capabilityLocks: KJAgentTaskCapabilityLock[];
    capabilityRegistry?: KJAgentCapabilityRegistry;
}
export type KJAgentToolResult = {
    readonly ok: true;
    readonly value: unknown;
} | {
    readonly ok: false;
    readonly error: {
        readonly code: string;
        readonly message: string;
    };
};
declare const geologyScalarRevisionHoleFields: readonly ['collarElevation', 'depth', 'station', 'initialWaterDepth', 'stableWaterDepth'];
export declare const KJDRAW_AGENT_TOOLS: readonly KJAgentToolDefinition[];
/** Model-neutral starter tools. Bind one authorized document per session.
 * Only definitions/call belong in the model adapter. approve/reject are trusted
 * host operations, not model-callable tools and not authentication mechanisms.
 */
export declare class KJAgentToolSession {
    #private;
    /** Read-only identity used to bind persisted tasks to this exact drawing. */
    get documentId(): string;
    get revision(): number;
    get units(): string;
    /** Immutable constructor policy. It narrows tools, not read-evidence or caller-intent guarantees. */
    get toolProfile(): KJAgentToolProfile;
    get geologyColumnKnowledge(): Readonly<{
        id: string;
        version: string;
        sha256: string;
    }> | undefined;
    /** Exact instance/SDK attachment check for trusted host orchestration. */
    get geologySectionKnowledge(): Readonly<{
        id: string;
        version: string;
        sha256: string;
    }> | undefined;
    isBoundTo(document: KJDocument): boolean;
    /** Bind unit schemas to the drawing so models see its canonical unit name. */
    get definitions(): readonly KJAgentToolDefinition[];
    constructor(sdk: KJDrawSDK, document: KJDocument, options?: KJAgentToolSessionOptions);
    /** Trusted host operation: verify saved parameters against all current generated objects.
     * Registration is bound to this exact document revision and is not model-callable. */
    registerRoadDrawingRecipe(recipe: unknown): Promise<ReadonlyDeep<KJRestoredRoadDrawingRecipe>>;
    /** Host-only registration of explicitly selected data. Assets belong to this
     * exact session/document instance; they are never loaded by model paths or URLs. */
    registerInputAsset(input: unknown): Promise<ReadonlyDeep<KJAgentInputAssetDescriptor>>;
    call(name: string, input: unknown): Promise<KJAgentToolResult>;
    /** Bind one in-memory reviewed proposal to the exact persisted running task. Host-only. */
    bindTaskProposal(planId: string, input: KJAgentTaskProposalBinding): void;
    /** Approve an exact task-bound mutation; geometry, checks and task receipt commit atomically. */
    approveTask(planId: string, reviewerId: string, at: string): Promise<KJAgentToolResult>;
    /** Host-only. Build a fresh proposal from the original explicit request.
     * No implicit approval, stale plan reuse or transfer of task bindings. */
    repreview(planId: string, expectedRevision: number): Promise<KJAgentToolResult>;
    /** Invoke only after an authenticated host collected review of these exact arguments. */
    approve(planId: string, reviewerId: string): Promise<KJAgentToolResult>;
    reject(planId: string, reviewerId: string): KJAgentToolResult;
}
