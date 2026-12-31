import type { KJDxfPlotSettings } from './plot-settings.js';
import type { KJContourBackendOptions } from './geometry/contour-wasm.js';
import type { ReadonlyDeep } from './utils.js';
import type { KJPointInput } from './grips.js';
import type { KJDocument } from './document.js';
import type { KJSelectionManager } from './selection.js';
import type { KJObjectPatch, KJTransaction } from './transaction.js';
import type { KJObjectPayload, KJObjectRecord, KJObjectSpec } from './schema.js';
import type { Point3 } from './geometry/index.js';
export interface KJCommandEnvelopeContext {
    readonly id?: unknown;
    readonly schema?: unknown;
    readonly schemaVersion?: unknown;
    readonly origin?: unknown;
}
export interface KJSolidSerialization extends Record<string, unknown> {
    validation?: {
        readonly valid?: boolean;
    };
}
export interface KJSolidSession {
    readonly volume: number;
    serialize(): KJSolidSerialization;
    transform(matrix: unknown): KJSolidSession;
    boolean(other: KJSolidSession, operation: unknown): KJSolidSession;
    validate(): unknown;
    close(): void;
}
export interface KJSolidAuthority extends Record<string, unknown> {
    readonly authoritative: true;
    openMesh(input: {
        vertices: unknown;
        triangles: unknown;
    }): KJSolidSession;
}
export interface KJCommandSDKContext {
    readonly solidAuthority?: unknown;
    readonly contourBackend?: KJContourBackendOptions;
    getSelectionManager(documentId?: string | null): KJSelectionManager | null;
}
export interface KJCommandContext {
    readonly sdk: KJCommandSDKContext;
    readonly document: KJDocument;
    readonly transaction: KJTransaction;
    readonly author?: unknown;
    readonly expectedRevision?: number;
    readonly commandEnvelope?: KJCommandEnvelopeContext | null;
    readonly events?: unknown;
    readonly extensions?: unknown;
    /** Registry definition reviewed by a caller before an asynchronous execution boundary. */
    readonly expectedDefinition?: KJRegisteredCommand;
}
export type KJCommandInputContext = Partial<KJCommandContext>;
export interface KJEntityBatchSpec extends Record<string, unknown> {
    type?: string;
    payload?: KJObjectPayload;
    options?: KJObjectSpec;
    attributeSequence?: KJEntityBatchAttributeSequence;
    layerName?: string;
    layer?: {
        color?: unknown;
        visible?: unknown;
        frozen?: unknown;
        locked?: unknown;
        plottable?: unknown;
    };
}
export interface KJEntityBatchAttributeSequence {
    attributes: {
        id: string;
        payload: KJObjectPayload;
    }[];
    sequenceEnd: {
        id: string;
        dxfOwnerMode: 'insert' | 'space';
        layerId?: string;
    };
}
export interface KJEntityBatchResources {
    linetypes: {
        id: string;
        name: string;
        pattern: number[];
    }[];
    layers: {
        id: string;
        name: string;
        color: number;
        linetypeId: string;
        lineweight: number;
    }[];
    textStyles?: {
        id: string;
        name: string;
        payload: KJObjectPayload;
    }[];
    dimensionStyles?: {
        id: string;
        name: string;
        payload: KJObjectPayload;
    }[];
    blocks?: {
        id: string;
        name: string;
        basePoint: KJPointInput;
        entities: KJEntityBatchSpec[];
    }[];
}
export interface KJEntityBatchLayout {
    id: string;
    blockRecordId: string;
    name: string;
    dxfPlotSettings: KJDxfPlotSettings;
    viewport: {
        id: string;
        center: KJPointInput;
        width: number;
        height: number;
        viewCenter: KJPointInput;
        viewHeight: number;
        twistAngle: number;
        modelUnits: 'millimeter' | 'meter' | 'inch' | 'foot';
        scaleDenominator: number;
    };
}
export interface KJBlockAttributeDefinitionInput {
    readonly tag: string;
    readonly prompt?: string;
    readonly defaultValue?: string | number | boolean;
    readonly position?: KJPointInput;
    readonly height?: number;
    readonly rotation?: number;
    readonly flags?: number;
    readonly layerId?: string;
}
/**
 * Extensible command argument bag. Known core fields are typed for editor and
 * framework consumers; third-party commands may add names through the index
 * signature without weakening the SDK through an untyped escape hatch.
 */
export interface KJCommandArguments extends Record<string, unknown> {
    replaceIds?: readonly string[];
    targetHistoryId?: string;
    resources?: KJEntityBatchResources;
    layout?: KJEntityBatchLayout;
    systemVariables?: {
        readonly PDMODE?: number;
        readonly PDSIZE?: number;
    };
    id?: string;
    ids?: readonly string[];
    firstId?: string;
    secondId?: string;
    boundaryIds?: readonly string[];
    ownerId?: string | null;
    layerId?: string;
    layoutId?: string;
    layoutName?: string;
    blockRecordId?: string;
    name?: string;
    newName?: string | null;
    type?: string;
    operation?: string;
    operator?: string;
    mode?: string;
    query?: string;
    property?: string;
    status?: string;
    referenceType?: string;
    componentId?: string;
    version?: string;
    locale?: string;
    category?: string;
    cursor?: string | number;
    gripId?: string;
    sha256?: string | null;
    checkedAt?: unknown;
    author?: unknown;
    value?: unknown;
    source?: unknown;
    other?: unknown;
    otherDocument?: unknown;
    payload?: KJObjectPayload;
    patch?: KJObjectPatch;
    properties?: KJObjectPayload;
    options?: KJObjectSpec;
    payloadPatch?: KJObjectPayload;
    connectorPayloadPatch?: KJObjectPayload;
    entities?: readonly KJEntityBatchSpec[];
    modes?: readonly string[];
    kinds?: readonly string[];
    types?: readonly string[];
    boundaryLoops?: unknown;
    vertices?: readonly KJPointInput[];
    sourceIds?: readonly string[];
    loopIndex?: unknown;
    attributes?: unknown;
    attributeValues?: Readonly<Record<string, unknown>>;
    attributeDefinitions?: readonly KJBlockAttributeDefinitionInput[];
    mappings?: unknown;
    pattern?: unknown;
    settings?: Record<string, unknown>;
    parameters?: unknown;
    /** SPLINE BREAK only: parameter in the native knot domain. */
    parameter?: number;
    position?: unknown;
    insertionPoint?: unknown;
    center?: KJPointInput;
    basePoint?: KJPointInput;
    from?: KJPointInput;
    to?: KJPointInput;
    start?: KJPointInput;
    end?: KJPointInput;
    lineStart?: KJPointInput;
    lineEnd?: KJPointInput;
    point?: KJPointInput;
    firstPoint?: KJPointInput;
    secondPoint?: KJPointInput;
    firstVector?: KJPointInput;
    secondVector?: KJPointInput;
    vertex?: KJPointInput;
    pickPoint?: KJPointInput;
    /** SPLINE TRIM only: disambiguates a pick in the native knot domain. */
    pickParameter?: number;
    sidePoint?: KJPointInput;
    points?: readonly KJPointInput[];
    origin?: unknown;
    xAxis?: unknown;
    yAxis?: unknown;
    viewCenter?: unknown;
    frozenLayerIds?: readonly string[];
    matrix?: unknown;
    scale?: unknown;
    factor?: unknown;
    angle?: unknown;
    angleDegrees?: unknown;
    rotation?: unknown;
    radius?: unknown;
    text?: unknown;
    textPosition?: unknown;
    textHeight?: unknown;
    styleId?: unknown;
    attachmentPoint?: unknown;
    arrowEnabled?: unknown;
    distance?: unknown;
    tolerance?: unknown;
    /** BREAK controls only: resolve omitted pick tolerance from the actual target type. */
    toleranceMode?: 'entity-default';
    segmentIndex?: unknown;
    vertexIndex?: unknown;
    bulge?: unknown;
    sweepDegrees?: unknown;
    distance1?: unknown;
    distance2?: unknown;
    dx?: unknown;
    dy?: unknown;
    rows?: unknown;
    columns?: unknown;
    rowSpacing?: unknown;
    columnSpacing?: unknown;
    count?: unknown;
    items?: unknown;
    width?: unknown;
    height?: unknown;
    viewHeight?: unknown;
    twistAngle?: unknown;
    patternScale?: unknown;
    patternAngle?: unknown;
    color?: unknown;
    lineweight?: unknown;
    linetypeId?: unknown;
    fontFamily?: unknown;
    fontFile?: unknown;
    bigFontFile?: unknown;
    fixedHeight?: unknown;
    widthFactor?: unknown;
    obliqueAngle?: unknown;
    current?: unknown;
    description?: unknown;
    patternName?: unknown;
    enabled?: unknown;
    visible?: unknown;
    frozen?: unknown;
    locked?: unknown;
    plottable?: unknown;
    solid?: unknown;
    append?: unknown;
    keepSource?: unknown;
    eraseSource?: unknown;
    eraseSources?: unknown;
    includeErased?: unknown;
    includeSource?: unknown;
    rotateItems?: unknown;
    selectable?: unknown;
    side?: unknown;
    limit?: unknown;
    maxDefinitionEntities?: unknown;
    maxBlockDepth?: unknown;
    maxExpandedEntities?: unknown;
}
export interface KJCommandDefinition {
    readonly id: string;
    readonly title?: string;
    readonly aliases?: readonly string[];
    readonly transactional?: boolean;
    readonly capabilities?: Record<string, unknown>;
    readonly execute: (context: KJCommandContext, args: KJCommandArguments) => unknown | Promise<unknown>;
    readonly canExecute?: (context: KJCommandInputContext, args: KJCommandArguments) => boolean | Promise<boolean>;
}
export interface KJRegisteredCommand extends KJCommandDefinition {
    readonly owner: string;
    readonly aliases: readonly string[];
    readonly capabilities: ReadonlyDeep<Record<string, unknown>>;
}
/**
 * Exact, machine-readable scope of the built-in command implementations.
 * A command being registered never implies that it supports every entity type.
 */
export declare const KJ_CORE_COMMAND_CAPABILITIES: {
    readonly UNDO: {
        domain: string;
    };
    readonly REDO: {
        domain: string;
    };
    readonly SELECT: {
        readonly domain: string;
        readonly operations: readonly string[];
    };
    readonly SELECTIONSAVE: {
        domain: string;
        persistence: string;
    };
    readonly SELECTIONRESTORE: {
        domain: string;
        persistence: string;
    };
    readonly CREATE: {
        domain: string;
        supportedEntityTypes: string;
    };
    readonly CREATEBATCH: {
        domain: string;
        supportedEntityTypes: string;
        atomic: boolean;
        maximumEntities: number;
    };
    readonly STRUCTURALEDIT: {
        readonly domain: string;
        readonly precision: string;
        readonly operations: readonly string[];
        readonly atomic: boolean;
        readonly stableIdentity: boolean;
        readonly maximumChangedEntities: number;
        readonly maximumReconnections: number;
        readonly reconnectEntityTypes: readonly string[];
        readonly semanticInference: string;
    };
    readonly TEXTEDIT: {
        readonly domain: string;
        readonly precision: string;
        readonly supportedEntityTypes: readonly string[];
        readonly atomic: boolean;
        readonly stableIdentity: boolean;
        readonly maximumChangedEntities: number;
        readonly requiresExpectedText: boolean;
    };
    readonly ROAD_DRAWING_UPDATE: {
        domain: string;
        atomic: boolean;
        stableIds: boolean;
        requiresUnmodifiedPrevious: boolean;
    };
    readonly GEOLOGY_DRAWING_UPDATE: {
        domain: string;
        atomic: boolean;
        preservesUnchangedObjects: boolean;
        requiresUnmodifiedPrevious: boolean;
    };
    readonly ERASE: {
        domain: string;
        supportedObjectKinds: string;
    };
    readonly RESTORE: {
        domain: string;
        supportedObjectKinds: string;
    };
    readonly PROPERTIES: {
        domain: string;
        supportedObjectKinds: string;
    };
    readonly SETVAR: {
        domain: string;
    };
    readonly LAYERNEW: {
        domain: string;
    };
    readonly LAYERCURRENT: {
        domain: string;
    };
    readonly LAYERUPDATE: {
        domain: string;
    };
    readonly LAYERDELETE: {
        domain: string;
        guard: string;
    };
    readonly MOVE: {
        domain: string;
        precision: string;
        supportedEntityTypes: readonly string[];
    };
    readonly ROTATE: {
        domain: string;
        precision: string;
        supportedEntityTypes: readonly string[];
    };
    readonly SCALE: {
        domain: string;
        precision: string;
        supportedEntityTypes: readonly string[];
    };
    readonly COPY: {
        domain: string;
        precision: string;
        supportedEntityTypes: readonly string[];
    };
    readonly MIRROR: {
        domain: string;
        precision: string;
        supportedEntityTypes: readonly string[];
    };
    readonly ARRAYRECT: {
        domain: string;
        precision: string;
        supportedEntityTypes: readonly string[];
    };
    readonly ARRAYPOLAR: {
        domain: string;
        precision: string;
        supportedEntityTypes: readonly string[];
    };
    readonly OFFSET: {
        readonly domain: string;
        readonly precision: string;
        readonly supportedEntityTypes: readonly string[];
    };
    readonly CONTOUROFFSET: {
        readonly domain: string;
        readonly precision: string;
        readonly supportedEntityTypes: readonly string[];
        readonly atomic: boolean;
        readonly preservesSources: boolean;
        readonly multipleResults: boolean;
        readonly emptyResultCommits: boolean;
        readonly requiresExpectedRevision: boolean;
        readonly requiresUnits: boolean;
    };
    readonly CONTOURBOOLEAN: {
        readonly domain: string;
        readonly precision: string;
        readonly operations: readonly string[];
        readonly supportedEntityTypes: readonly string[];
        readonly atomic: boolean;
        readonly preservesSources: boolean;
        readonly multipleResults: boolean;
        readonly emptyResultCommits: boolean;
        readonly requiresExpectedRevision: boolean;
        readonly requiresUnits: boolean;
    };
    readonly CONTOURBOUNDARIES: {
        readonly domain: string;
        readonly precision: string;
        readonly supportedEntityTypes: readonly string[];
        readonly atomic: boolean;
        readonly preservesSources: boolean;
        readonly multipleResults: boolean;
        readonly requiresExpectedRevision: boolean;
        readonly requiresUnits: boolean;
        readonly requiresReviewedGeometry: boolean;
    };
    readonly BREAK: {
        readonly domain: string;
        readonly precision: string;
        readonly supportedEntityTypes: readonly string[];
        readonly deterministicPieces: boolean;
        readonly splineContract: string;
    };
    readonly JOIN: {
        readonly domain: string;
        readonly precision: string;
        readonly supportedEntityTypes: readonly string[];
        readonly maximumEntities: number;
    };
    readonly EXPLODE: {
        readonly domain: string;
        readonly precision: string;
        readonly supportedEntityTypes: readonly string[];
    };
    readonly TRIM: {
        readonly domain: string;
        readonly precision: string;
        readonly targetEntityTypes: readonly string[];
        readonly boundaryEntityTypes: readonly string[];
        readonly splineBoundaryEntityTypes: readonly string[];
        readonly splineContract: string;
    };
    readonly EXTEND: {
        readonly domain: string;
        readonly precision: string;
        readonly targetEntityTypes: readonly string[];
        readonly boundaryEntityTypes: readonly string[];
    };
    readonly LENGTHEN: {
        readonly domain: string;
        readonly precision: string;
        readonly supportedEntityTypes: readonly string[];
        readonly modes: readonly string[];
        readonly stableIdentity: boolean;
    };
    readonly STRETCH: {
        readonly domain: string;
        readonly precision: string;
        readonly supportedEntityTypes: readonly string[];
        readonly selection: string;
        readonly maximumEntities: number;
        readonly stableIdentity: boolean;
    };
    readonly PEDIT: {
        readonly domain: string;
        readonly precision: string;
        readonly supportedEntityTypes: readonly string[];
        readonly operations: readonly string[];
        readonly stableIdentity: boolean;
    };
    readonly CHAMFER: {
        readonly domain: string;
        readonly precision: string;
        readonly supportedEntityTypes: readonly string[];
    };
    readonly FILLET: {
        readonly domain: string;
        readonly precision: string;
        readonly supportedEntityTypes: readonly string[];
    };
    readonly GRIPEDIT: {
        domain: string;
        precision: string;
        supportedEntityTypes: readonly string[];
    };
    readonly LENGTH: {
        readonly domain: string;
        readonly exactEntityTypes: readonly string[];
        readonly approximateEntityTypes: readonly string[];
    };
    readonly AREA: {
        readonly domain: string;
        readonly exactEntityTypes: readonly string[];
    };
    readonly DISTANCE: {
        readonly domain: string;
        readonly precision: string;
        readonly modes: readonly string[];
        readonly supportedEntityTypes: readonly string[];
    };
    readonly ANGLE: {
        readonly domain: string;
        readonly precision: string;
        readonly modes: readonly string[];
    };
    readonly INTERSECT: {
        readonly domain: string;
        readonly precision: string;
        readonly supportedEntityTypes: readonly string[];
    };
    readonly NEAREST: {
        readonly domain: string;
        readonly precision: string;
        readonly supportedEntityTypes: readonly string[];
    };
    readonly ORTHO: {
        domain: string;
        systemVariable: string;
    };
    readonly POLAR: {
        readonly domain: string;
        readonly systemVariables: readonly string[];
    };
    readonly SNAPSETTINGS: {
        domain: string;
        snapModes: readonly ["endpoint", "midpoint", "center", "quadrant", "insertion", "node", "nearest", "intersection", "perpendicular", "tangent"];
    };
    readonly BLOCKCREATE: {
        domain: string;
        precision: string;
        supportedEntityTypes: readonly string[];
    };
    readonly BLOCKINSERT: {
        domain: string;
        entityType: string;
    };
    readonly COMPONENTSEARCH: {
        domain: string;
        operation: string;
        catalog: string;
        pagination: string;
        maximumResults: number;
    };
    readonly COMPONENTINSERT: {
        domain: string;
        operation: string;
        entityType: string;
        definitionType: string;
        atomic: boolean;
        maximumDefinitionEntities: number;
    };
    readonly BLOCKINSTANCEUPDATE: {
        domain: string;
        scope: string;
        entityType: string;
        stableIdentity: boolean;
    };
    readonly BLOCKDEFINITIONUPDATE: {
        domain: string;
        scope: string;
        stableIdentity: boolean;
    };
    readonly XREFATTACH: {
        domain: string;
        authority: string;
        remoteUrls: boolean;
    };
    readonly XREFRELOAD: {
        domain: string;
        authority: string;
    };
    readonly XREFDETACH: {
        domain: string;
    };
    readonly GROUP: {
        domain: string;
        persistence: string;
    };
    readonly DESIGNCREATE: {
        domain: string;
        persistence: string;
        atomic: boolean;
        maximumEntities: number;
    };
    readonly DESIGNUPDATE: {
        domain: string;
        atomic: boolean;
        stableIdentity: boolean;
        requiresUnmodifiedGeometry: boolean;
    };
    readonly DESIGNDELETE: {
        domain: string;
        atomic: boolean;
        preservesGeometry: boolean;
    };
    readonly HATCH: {
        readonly domain: string;
        readonly entityType: string;
        readonly boundaryModes: readonly string[];
    };
    readonly HATCHEDIT: {
        readonly domain: string;
        readonly entityType: string;
        readonly operations: readonly string[];
        readonly exactSourceTypes: readonly string[];
        readonly openEllipseArcBoundary: boolean;
        readonly splineBoundaryContract: string;
        readonly stableIdentity: boolean;
    };
    readonly LEADER: {
        domain: string;
        entityType: string;
        annotationType: string;
        atomic: boolean;
        maximumVertices: number;
    };
    readonly LEADEREDIT: {
        domain: string;
        entityType: string;
        annotationType: string;
        atomic: boolean;
        stableIdentity: boolean;
    };
    readonly LINETYPE: {
        readonly domain: string;
        readonly table: string;
        readonly operations: readonly string[];
    };
    readonly TEXTSTYLE: {
        readonly domain: string;
        readonly table: string;
        readonly operations: readonly string[];
    };
    readonly DIMSTYLE: {
        readonly domain: string;
        readonly table: string;
        readonly operations: readonly string[];
    };
    readonly UCS: {
        readonly domain: string;
        readonly table: string;
        readonly operations: readonly string[];
    };
    readonly LAYOUT: {
        readonly domain: string;
        readonly operations: readonly string[];
    };
    readonly VIEWPORT: {
        readonly domain: string;
        readonly entityType: string;
        readonly operations: readonly string[];
    };
    readonly PLOTSETUP: {
        readonly domain: string;
        readonly persistence: string;
        readonly devices: readonly string[];
    };
    readonly PLOTSTYLE: {
        domain: string;
        persistence: string;
    };
    readonly SEARCH: {
        readonly domain: string;
        readonly fields: readonly string[];
    };
    readonly COMPARE: {
        readonly domain: string;
        readonly identity: string;
        readonly classifications: readonly string[];
    };
    readonly SOLIDBOX: {
        domain: string;
        authority: string;
        operation: string;
    };
    readonly SOLIDCYLINDER: {
        domain: string;
        authority: string;
        operation: string;
    };
    readonly SOLIDCONE: {
        domain: string;
        authority: string;
        operation: string;
    };
    readonly SOLIDSPHERE: {
        domain: string;
        authority: string;
        operation: string;
    };
    readonly SOLIDSWEEP: {
        domain: string;
        authority: string;
        operation: string;
        profile: string;
    };
    readonly SOLIDLOFT: {
        domain: string;
        authority: string;
        operation: string;
        profile: string;
    };
    readonly SOLIDTRANSFORM: {
        domain: string;
        authority: string;
        operation: string;
    };
    readonly SOLIDBOOLEAN: {
        readonly domain: string;
        readonly authority: string;
        readonly operations: readonly string[];
        readonly exactScope: string;
    };
    readonly SOLIDVALIDATE: {
        readonly domain: string;
        readonly authority: string;
        readonly checks: readonly string[];
    };
    readonly SOLIDVOLUME: {
        domain: string;
        authority: string;
        precision: string;
    };
};
export declare class KJCommandRegistry {
    #private;
    register(definition: KJCommandDefinition, { owner, replace }?: {
        owner?: string;
        replace?: boolean;
    }): () => boolean;
    resolve(id: unknown): KJRegisteredCommand | null;
    list(): KJRegisteredCommand[];
    removeOwner(owner: unknown): number;
    execute(id: unknown, context?: KJCommandInputContext, args?: KJCommandArguments): Promise<unknown>;
    /**
     * Trusted orchestration hook for composing one already-resolved transactional
     * command with other document-owned records in the caller's transaction.
     * It deliberately accepts an exact registered definition rather than a model
     * supplied command name, and preserves the normal edit-scope enforcement.
     */
    executeRegisteredInTransaction(command: KJRegisteredCommand, context: KJCommandContext, args?: KJCommandArguments): Promise<unknown>;
}
export declare function registerCoreCommands(registry: KJCommandRegistry): () => void;
interface KJStructuralReconnection {
    readonly id: string;
    readonly type: 'LINE' | 'LWPOLYLINE';
    readonly points: readonly Point3[];
    readonly layerId: string;
}
interface KJStructuralCreation {
    readonly id: string;
    readonly type: 'LINE' | 'LWPOLYLINE' | 'HATCH' | 'TEXT';
    readonly payload: KJObjectPayload;
}
interface KJPreparedStructuralEdit {
    readonly eraseIds: readonly string[];
    readonly effectiveEraseIds: readonly string[];
    readonly reconnections: readonly KJStructuralReconnection[];
    readonly creations: readonly KJStructuralCreation[];
    readonly relayer: Readonly<{
        ids: readonly string[];
        layerId: string;
    }> | null;
}
/** Shared core/approval-preview preflight; counts actual owned erase records. */
export declare function prepareStructuralEdit(document: KJDocument, args: KJCommandArguments): KJPreparedStructuralEdit;
/** Use within document.transact. Let errors propagate to roll back the entire operation. */
export declare function createEntityBatch({ document, transaction }: Pick<KJCommandContext, 'document' | 'transaction'>, args?: KJCommandArguments): KJObjectRecord[];
export {};
