// Generated from commands.ts by scripts/build-typescript.mjs. Do not edit directly.
import { KJRegistrationError, KJValidationError } from './errors.js';
import { checkCircleTransforms } from './geometry/transform-contact.js';
import { lineReflection } from './geometry/mirror.js';
import { retireArcTips, withArcTips } from './geometry/arc-transform.js';
import { validatePlotSettings } from './plot-settings.js';
import { paperLimitsFromPlotSettings } from './layout-geometry.js';
import { createCommandEditScope } from './edit-policy.js';
import { applyRoadDrawingRevision } from './road-drawing-update.js';
import { applyGeologyDrawingRevision, createGeologyDrawingRecipe } from './geology-drawing-update.js';
import { KJDocument as GeologyRecipeDocument } from './document.js';
import { createDesignRelations, deleteDesignRelations, readDesignRelations, updateDesignRelations } from './design-relations.js';
import { createEraseImpact } from './erase-impact.js';
import { applyTextEdits, validateTextEdits } from './text-edit.js';
import { applyHatchPatternEdits, validateHatchPatternEdits, nativeHatchPattern } from './agent-hatch-pattern.js';
import { editHatch } from './hatch-edit.js';
import { insertCatalogComponent, searchComponentCatalog } from './component-library.js';
import { applyPlanarContourEdit } from './planar-contours.js';
import { applyPlanarBoundaryExtraction } from './planar-boundary-edit.js';
import { entityArea2, entityLength2, distance2, dot2, invert3, multiply3, rotationAround3, scaleAround3, transformEntityPayload, transformPoint3, translation3, vec2, subtract2 } from './geometry/index.js';
import { clone, deepFreeze, normalizeName, stableHash } from './utils.js';
import { editEntityGrip } from './grips.js';
import { layoutCadText } from './geometry/text-layout.js';
import { migrateBreakDimensionAssociations, migrateCircleBreakDimensionAssociations, migratePolylineDimensionAssociations, normalizeDimensionAssociations, refreshAssociativeDimensions, requireAssociativeDimensionSourceIdentity } from './dimension-associations.js';
import { intersectEntityPair2, nearestPointOnEntity2 } from './snapping.js';
import { KJ_SNAP_MODES } from './snapping.js';
import { selectEntitiesByProperty } from './selection.js';
import { breakEntityPayloads, chamferLinePair, editPolylinePayload, explodeEntity, extendEntityPayload, filletLinePair, joinEntityPayloads, lengthenEntityPayload, offsetEntityPayload, resolvePolylineEditLocation, stretchEntityPayload, trimEntityPayloads } from './editing.js';
const AFFINE_ENTITY_TYPES = Object.freeze([
    'LINE',
    'RAY',
    'XLINE',
    'POINT',
    'CIRCLE',
    'ARC',
    'LWPOLYLINE',
    'POLYLINE',
    'WIPEOUT',
    'REVISION_CLOUD',
    'SPLINE',
    'ELLIPSE',
    'TEXT',
    'MTEXT',
    'ATTDEF',
    'ATTRIB',
    'INSERT',
    'IMAGE',
    'HATCH',
    'LEADER',
    'MLEADER',
    'DIMENSION',
    'TOLERANCE',
    'VIEWPORT',
    'SOLID',
    'TRACE',
    'TABLE'
]);
export const KJ_CORE_COMMAND_CAPABILITIES = deepFreeze({
    UNDO: {
        domain: 'history'
    },
    REDO: {
        domain: 'history'
    },
    SELECT: {
        domain: 'selection',
        operations: [
            'replace',
            'add',
            'remove',
            'clear'
        ]
    },
    SELECTIONSAVE: {
        domain: 'selection',
        persistence: 'document-dictionary'
    },
    SELECTIONRESTORE: {
        domain: 'selection',
        persistence: 'document-dictionary'
    },
    CREATE: {
        domain: 'entity',
        supportedEntityTypes: '*'
    },
    CREATEBATCH: {
        domain: 'entity',
        supportedEntityTypes: '*',
        atomic: true,
        maximumEntities: 100000
    },
    STRUCTURALEDIT: {
        domain: 'topology',
        precision: 'exact',
        operations: [
            'erase',
            'reconnect',
            'relayer'
        ],
        atomic: true,
        stableIdentity: true,
        maximumChangedEntities: 64,
        maximumReconnections: 16,
        reconnectEntityTypes: [
            'LINE',
            'LWPOLYLINE'
        ],
        semanticInference: 'none'
    },
    TEXTEDIT: {
        domain: 'annotation',
        precision: 'exact',
        supportedEntityTypes: [
            'TEXT',
            'MTEXT'
        ],
        atomic: true,
        stableIdentity: true,
        maximumChangedEntities: 64,
        requiresExpectedText: true
    },
    ROAD_DRAWING_UPDATE: {
        domain: 'road-drawing',
        atomic: true,
        stableIds: true,
        requiresUnmodifiedPrevious: true
    },
    GEOLOGY_DRAWING_UPDATE: {
        domain: 'geology-drawing',
        atomic: true,
        preservesUnchangedObjects: true,
        requiresUnmodifiedPrevious: true
    },
    ERASE: {
        domain: 'object',
        supportedObjectKinds: '*'
    },
    RESTORE: {
        domain: 'object',
        supportedObjectKinds: '*'
    },
    PROPERTIES: {
        domain: 'object',
        supportedObjectKinds: '*'
    },
    SETVAR: {
        domain: 'document'
    },
    LAYERNEW: {
        domain: 'layer'
    },
    LAYERCURRENT: {
        domain: 'layer'
    },
    LAYERUPDATE: {
        domain: 'layer'
    },
    LAYERDELETE: {
        domain: 'layer',
        guard: 'referential-integrity'
    },
    MOVE: {
        domain: 'geometry',
        precision: 'exact',
        supportedEntityTypes: AFFINE_ENTITY_TYPES
    },
    ROTATE: {
        domain: 'geometry',
        precision: 'exact',
        supportedEntityTypes: AFFINE_ENTITY_TYPES
    },
    SCALE: {
        domain: 'geometry',
        precision: 'exact-uniform',
        supportedEntityTypes: AFFINE_ENTITY_TYPES
    },
    COPY: {
        domain: 'geometry',
        precision: 'exact',
        supportedEntityTypes: AFFINE_ENTITY_TYPES
    },
    MIRROR: {
        domain: 'geometry',
        precision: 'exact',
        supportedEntityTypes: AFFINE_ENTITY_TYPES
    },
    ARRAYRECT: {
        domain: 'geometry',
        precision: 'exact',
        supportedEntityTypes: AFFINE_ENTITY_TYPES
    },
    ARRAYPOLAR: {
        domain: 'geometry',
        precision: 'exact',
        supportedEntityTypes: AFFINE_ENTITY_TYPES
    },
    OFFSET: {
        domain: 'geometry',
        precision: 'exact',
        supportedEntityTypes: [
            'LINE',
            'RAY',
            'XLINE',
            'CIRCLE',
            'ARC'
        ]
    },
    CONTOUROFFSET: {
        domain: 'geometry',
        precision: 'native-arcs',
        supportedEntityTypes: [
            'LWPOLYLINE',
            'CIRCLE'
        ],
        atomic: true,
        preservesSources: true,
        multipleResults: true,
        emptyResultCommits: false,
        requiresExpectedRevision: true,
        requiresUnits: true
    },
    CONTOURBOOLEAN: {
        domain: 'geometry',
        precision: 'native-arcs',
        operations: [
            'union',
            'intersection',
            'difference'
        ],
        supportedEntityTypes: [
            'LWPOLYLINE',
            'CIRCLE'
        ],
        atomic: true,
        preservesSources: true,
        multipleResults: true,
        emptyResultCommits: false,
        requiresExpectedRevision: true,
        requiresUnits: true
    },
    CONTOURBOUNDARIES: {
        domain: 'geometry',
        precision: 'native-arcs',
        supportedEntityTypes: [
            'LINE',
            'ARC',
            'CIRCLE',
            'LWPOLYLINE'
        ],
        atomic: true,
        preservesSources: true,
        multipleResults: true,
        requiresExpectedRevision: true,
        requiresUnits: true,
        requiresReviewedGeometry: true
    },
    BREAK: {
        domain: 'topology',
        precision: 'exact',
        supportedEntityTypes: [
            'LINE',
            'ARC',
            'CIRCLE',
            'ELLIPSE',
            'LWPOLYLINE',
            'POLYLINE',
            'SPLINE'
        ],
        deterministicPieces: true,
        splineContract: 'bounded-clamped-XY-control-points-native-knots'
    },
    JOIN: {
        domain: 'topology',
        precision: 'exact',
        supportedEntityTypes: [
            'LINE',
            'ARC',
            'ELLIPSE',
            'LWPOLYLINE',
            'POLYLINE'
        ],
        maximumEntities: 4096
    },
    EXPLODE: {
        domain: 'topology',
        precision: 'exact',
        supportedEntityTypes: [
            'LWPOLYLINE',
            'POLYLINE',
            'REVISION_CLOUD',
            'WIPEOUT'
        ]
    },
    TRIM: {
        domain: 'topology',
        precision: 'exact',
        targetEntityTypes: [
            'LINE',
            'ARC',
            'CIRCLE',
            'ELLIPSE',
            'LWPOLYLINE',
            'POLYLINE',
            'SPLINE'
        ],
        boundaryEntityTypes: [
            'LINE',
            'RAY',
            'XLINE',
            'CIRCLE',
            'ARC'
        ],
        splineBoundaryEntityTypes: [
            'LINE',
            'RAY',
            'XLINE',
            'CIRCLE',
            'ARC',
            'ELLIPSE',
            'SPLINE'
        ],
        splineContract: 'bounded-clamped-XY-control-points-native-knots-transverse-cuts'
    },
    EXTEND: {
        domain: 'topology',
        precision: 'exact',
        targetEntityTypes: [
            'LINE',
            'ARC',
            'ELLIPSE',
            'LWPOLYLINE',
            'POLYLINE'
        ],
        boundaryEntityTypes: [
            'LINE',
            'RAY',
            'XLINE',
            'CIRCLE',
            'ARC'
        ]
    },
    LENGTHEN: {
        domain: 'topology',
        precision: 'exact',
        supportedEntityTypes: [
            'LINE',
            'ARC',
            'ELLIPSE'
        ],
        modes: [
            'TOTAL',
            'DELTA',
            'PERCENT',
            'DYNAMIC'
        ],
        stableIdentity: true
    },
    STRETCH: {
        domain: 'topology',
        precision: 'exact',
        supportedEntityTypes: [
            'LINE',
            'LWPOLYLINE',
            'POLYLINE'
        ],
        selection: 'crossing-window',
        maximumEntities: 4096,
        stableIdentity: true
    },
    PEDIT: {
        domain: 'topology',
        precision: 'exact',
        supportedEntityTypes: [
            'LWPOLYLINE',
            'POLYLINE'
        ],
        operations: [
            'INSERT',
            'DELETE',
            'SET_BULGE',
            'SET_WIDTH',
            'REVERSE'
        ],
        stableIdentity: true
    },
    CHAMFER: {
        domain: 'topology',
        precision: 'exact',
        supportedEntityTypes: [
            'LINE'
        ]
    },
    FILLET: {
        domain: 'topology',
        precision: 'exact',
        supportedEntityTypes: [
            'LINE'
        ]
    },
    GRIPEDIT: {
        domain: 'geometry',
        precision: 'exact',
        supportedEntityTypes: AFFINE_ENTITY_TYPES
    },
    LENGTH: {
        domain: 'measurement',
        exactEntityTypes: [
            'LINE',
            'RAY',
            'XLINE',
            'CIRCLE',
            'ARC',
            'LWPOLYLINE',
            'POLYLINE',
            'ELLIPSE',
            'SOLID',
            'TRACE'
        ],
        approximateEntityTypes: [
            'SPLINE'
        ]
    },
    AREA: {
        domain: 'measurement',
        exactEntityTypes: [
            'CIRCLE',
            'ELLIPSE',
            'LWPOLYLINE',
            'POLYLINE',
            'SOLID',
            'TRACE'
        ]
    },
    DISTANCE: {
        domain: 'measurement',
        precision: 'exact',
        modes: [
            'point-point',
            'point-entity'
        ],
        supportedEntityTypes: [
            'LINE',
            'RAY',
            'XLINE',
            'CIRCLE',
            'ARC',
            'LWPOLYLINE',
            'POLYLINE'
        ]
    },
    ANGLE: {
        domain: 'measurement',
        precision: 'exact',
        modes: [
            'vectors',
            'three-points'
        ]
    },
    INTERSECT: {
        domain: 'geometry-query',
        precision: 'exact',
        supportedEntityTypes: [
            'LINE',
            'RAY',
            'XLINE',
            'CIRCLE',
            'ARC',
            'LWPOLYLINE',
            'POLYLINE'
        ]
    },
    NEAREST: {
        domain: 'geometry-query',
        precision: 'exact',
        supportedEntityTypes: [
            'LINE',
            'RAY',
            'XLINE',
            'CIRCLE',
            'ARC',
            'LWPOLYLINE',
            'POLYLINE'
        ]
    },
    ORTHO: {
        domain: 'drafting-settings',
        systemVariable: 'ORTHOMODE'
    },
    POLAR: {
        domain: 'drafting-settings',
        systemVariables: [
            'POLARMODE',
            'POLARANG'
        ]
    },
    SNAPSETTINGS: {
        domain: 'drafting-settings',
        snapModes: KJ_SNAP_MODES
    },
    BLOCKCREATE: {
        domain: 'block',
        precision: 'exact',
        supportedEntityTypes: AFFINE_ENTITY_TYPES
    },
    BLOCKINSERT: {
        domain: 'block',
        entityType: 'INSERT'
    },
    COMPONENTSEARCH: {
        domain: 'component-library',
        operation: 'search',
        catalog: 'readonly',
        pagination: 'cursor',
        maximumResults: 50
    },
    COMPONENTINSERT: {
        domain: 'component-library',
        operation: 'insert',
        entityType: 'INSERT',
        definitionType: 'BLOCK_RECORD',
        atomic: true,
        maximumDefinitionEntities: 64
    },
    BLOCKINSTANCEUPDATE: {
        domain: 'block',
        scope: 'single-instance',
        entityType: 'INSERT',
        stableIdentity: true
    },
    BLOCKDEFINITIONUPDATE: {
        domain: 'block',
        scope: 'shared-definition',
        stableIdentity: true
    },
    XREFATTACH: {
        domain: 'external-reference',
        authority: 'local-file-or-project-asset',
        remoteUrls: false
    },
    XREFRELOAD: {
        domain: 'external-reference',
        authority: 'local-file-or-project-asset'
    },
    XREFDETACH: {
        domain: 'external-reference'
    },
    GROUP: {
        domain: 'group',
        persistence: 'document-dictionary'
    },
    DESIGNCREATE: {
        domain: 'design-relations',
        persistence: 'document-dictionary',
        atomic: true,
        maximumEntities: 64
    },
    DESIGNUPDATE: {
        domain: 'design-relations',
        atomic: true,
        stableIdentity: true,
        requiresUnmodifiedGeometry: true
    },
    DESIGNDELETE: {
        domain: 'design-relations',
        atomic: true,
        preservesGeometry: true
    },
    HATCH: {
        domain: 'entity',
        entityType: 'HATCH',
        boundaryModes: [
            'polyline',
            'line-arc-edges',
            'full-ellipse-edge',
            'verified-closed-spline-edge'
        ]
    },
    HATCHEDIT: {
        domain: 'entity',
        entityType: 'HATCH',
        operations: [
            'update-pattern',
            'add-island',
            'replace-island',
            'remove-island'
        ],
        exactSourceTypes: [
            'CIRCLE',
            'ELLIPSE',
            'SPLINE',
            'LINE',
            'ARC'
        ],
        openEllipseArcBoundary: false,
        splineBoundaryContract: 'closed-rational-quadratic-conic',
        stableIdentity: true
    },
    LEADER: {
        domain: 'annotation',
        entityType: 'LEADER',
        annotationType: 'MTEXT',
        atomic: true,
        maximumVertices: 4096
    },
    LEADEREDIT: {
        domain: 'annotation',
        entityType: 'LEADER',
        annotationType: 'MTEXT',
        atomic: true,
        stableIdentity: true
    },
    LINETYPE: {
        domain: 'table',
        table: 'linetypes',
        operations: [
            'create',
            'update'
        ]
    },
    TEXTSTYLE: {
        domain: 'table',
        table: 'textStyles',
        operations: [
            'create',
            'update',
            'set-current'
        ]
    },
    DIMSTYLE: {
        domain: 'table',
        table: 'dimensionStyles',
        operations: [
            'create',
            'update',
            'set-current'
        ]
    },
    UCS: {
        domain: 'table',
        table: 'ucs',
        operations: [
            'create',
            'update',
            'set-current'
        ]
    },
    LAYOUT: {
        domain: 'layout',
        operations: [
            'create',
            'set-current',
            'update'
        ]
    },
    VIEWPORT: {
        domain: 'layout',
        entityType: 'VIEWPORT',
        operations: [
            'create',
            'update'
        ]
    },
    PLOTSETUP: {
        domain: 'plot',
        persistence: 'layout',
        devices: [
            'pdf',
            'printer',
            'png'
        ]
    },
    PLOTSTYLE: {
        domain: 'plot',
        persistence: 'document-resource'
    },
    SEARCH: {
        domain: 'document-query',
        fields: [
            'id',
            'handle',
            'kind',
            'type',
            'name',
            'payload',
            'xdata'
        ]
    },
    COMPARE: {
        domain: 'document-query',
        identity: 'cad-handle',
        classifications: [
            'added',
            'removed',
            'changed',
            'unchanged'
        ]
    },
    SOLIDBOX: {
        domain: 'solid3d',
        authority: 'kjcore-rust-wasm',
        operation: 'primitive'
    },
    SOLIDCYLINDER: {
        domain: 'solid3d',
        authority: 'kjcore-rust-wasm',
        operation: 'primitive'
    },
    SOLIDCONE: {
        domain: 'solid3d',
        authority: 'kjcore-rust-wasm',
        operation: 'primitive'
    },
    SOLIDSPHERE: {
        domain: 'solid3d',
        authority: 'kjcore-rust-wasm',
        operation: 'primitive'
    },
    SOLIDSWEEP: {
        domain: 'solid3d',
        authority: 'kjcore-rust-wasm',
        operation: 'sweep',
        profile: 'convex'
    },
    SOLIDLOFT: {
        domain: 'solid3d',
        authority: 'kjcore-rust-wasm',
        operation: 'loft',
        profile: 'matched-convex'
    },
    SOLIDTRANSFORM: {
        domain: 'solid3d',
        authority: 'kjcore-rust-wasm',
        operation: 'matrix4'
    },
    SOLIDBOOLEAN: {
        domain: 'solid3d',
        authority: 'kjcore-rust-wasm',
        operations: [
            'union',
            'intersection',
            'difference'
        ],
        exactScope: 'axis-aligned-box'
    },
    SOLIDVALIDATE: {
        domain: 'solid3d-analysis',
        authority: 'kjcore-rust-wasm',
        checks: [
            'finite',
            'degenerate-triangles',
            'boundary-edges',
            'non-manifold-edges',
            'edge-orientation',
            'signed-volume'
        ]
    },
    SOLIDVOLUME: {
        domain: 'solid3d-analysis',
        authority: 'kjcore-rust-wasm',
        precision: 'exact-mesh'
    }
});
function executeHistoryCommand(context, args, kind) {
    if (!context.document) throw new KJValidationError(`${kind.toUpperCase()} requires a document`);
    if (Object.keys(args).some((key)=>key !== 'author' && key !== 'targetHistoryId')) throw new KJValidationError('History commands accept only author and targetHistoryId');
    if (Object.hasOwn(args, 'targetHistoryId') && (typeof args.targetHistoryId !== 'string' || !args.targetHistoryId)) throw new KJValidationError('History target identity must be a nonempty string');
    const origin = context.commandEnvelope?.origin;
    if (origin?.kind === 'ai' && !args.targetHistoryId) throw new KJValidationError('AI history approval requires the exact reviewed targetHistoryId');
    return context.document[kind]({
        author: args.author ?? context.author,
        source: `command:${kind.toUpperCase()}`,
        expectedRevision: context.expectedRevision,
        ...args.targetHistoryId ? {
            targetHistoryId: args.targetHistoryId
        } : {}
    });
}
export class KJCommandRegistry {
    #commands = new Map();
    register(definition, { owner = 'application', replace = false } = {}) {
        const id = String(definition?.id ?? '').trim().toUpperCase();
        if (!id || typeof definition?.execute !== 'function') throw new KJRegistrationError('Command requires id and execute');
        if (this.#commands.has(id) && !replace) throw new KJRegistrationError(`Command already registered: ${id}`);
        const commandBase = {
            title: id,
            transactional: true,
            aliases: [],
            capabilities: {},
            ...definition
        };
        const command = deepFreeze({
            ...commandBase,
            id,
            aliases: (definition.aliases ?? []).map((value)=>String(value).toUpperCase()),
            capabilities: clone(definition.capabilities ?? KJ_CORE_COMMAND_CAPABILITIES[id] ?? {}),
            owner: String(owner)
        });
        const keys = [
            id,
            ...command.aliases
        ];
        const conflict = keys.find((key)=>this.#commands.has(key) && !replace);
        if (conflict) throw new KJRegistrationError(`Command or alias already registered: ${conflict}`);
        for (const key of keys)this.#commands.set(key, command);
        return ()=>{
            let removed = false;
            for (const [key, value] of this.#commands)if (value === command) {
                this.#commands.delete(key);
                removed = true;
            }
            return removed;
        };
    }
    resolve(id) {
        return this.#commands.get(String(id).trim().toUpperCase()) ?? null;
    }
    list() {
        return [
            ...new Set(this.#commands.values())
        ];
    }
    removeOwner(owner) {
        const targets = new Set([
            ...this.#commands.values()
        ].filter((command)=>command.owner === owner));
        for (const [key, command] of this.#commands)if (targets.has(command)) this.#commands.delete(key);
        return targets.size;
    }
    async execute(id, context = {}, args = {}) {
        const command = this.resolve(id);
        if (!command) throw new KJValidationError(`Unknown command: ${id}`);
        if (context.expectedDefinition && command !== context.expectedDefinition) throw new KJValidationError(`Command changed before execution: ${command.id}`);
        if (command.id === 'CREATEBATCH' && command.owner === '@kanjieteam/kjdraw' && Object.hasOwn(args, 'entities')) validateCommandData(args, 'CREATEBATCH');
        if (command.id === 'STRUCTURALEDIT' && command.owner === '@kanjieteam/kjdraw') validateCommandData(args, 'STRUCTURALEDIT');
        if (command.id === 'TEXTEDIT' && command.owner === '@kanjieteam/kjdraw') validateTextEdits(args);
        if (command.id === 'HATCHPATTERN' && command.owner === '@kanjieteam/kjdraw') validateHatchPatternEdits(args);
        if (command.id === 'ROAD_DRAWING_UPDATE' && command.owner === '@kanjieteam/kjdraw') validateCommandData(args, 'ROAD_DRAWING_UPDATE');
        if (command.id === 'GEOLOGY_DRAWING_UPDATE' && command.owner === '@kanjieteam/kjdraw') validateCommandData(args, 'GEOLOGY_DRAWING_UPDATE');
        if ([
            'CONTOUROFFSET',
            'CONTOURBOOLEAN',
            'CONTOURBOUNDARIES'
        ].includes(command.id) && command.owner === '@kanjieteam/kjdraw') validateCommandData(args, command.id);
        if (command.transactional === false) {
            if (command.canExecute && !await command.canExecute(context, clone(args))) throw new KJValidationError(`Command is not available: ${command.id}`);
            return command.execute({
                ...context,
                transaction: null
            }, clone(args));
        }
        if (!context.document) throw new KJValidationError(`Command ${command.id} requires a document`);
        return context.document.transact(command.title ?? command.id, async (transaction)=>{
            return this.executeRegisteredInTransaction(command, {
                ...context,
                transaction
            }, args);
        }, {
            author: context.author,
            source: `command:${command.id}`,
            expectedRevision: context.expectedRevision,
            metadata: {
                commandId: command.id,
                ...[
                    'TRIM',
                    'EXTEND'
                ].includes(command.id) ? {
                    commandArgumentsDigest: stableHash(args)
                } : {},
                commandEnvelopeId: context.commandEnvelope?.id ?? null,
                commandProtocol: context.commandEnvelope ? `${context.commandEnvelope.schema}@${context.commandEnvelope.schemaVersion}` : null,
                commandOrigin: context.commandEnvelope?.origin ?? null
            }
        });
    }
    async executeRegisteredInTransaction(command, context, args = {}) {
        if (!command || this.resolve(command.id) !== command) throw new KJValidationError('Command changed before transactional composition');
        if (command.transactional === false) throw new KJValidationError(`Command cannot be composed transactionally: ${command.id}`);
        if (!context.document || !context.transaction) throw new KJValidationError(`Command ${command.id} requires a document transaction`);
        if (command.id === 'CREATEBATCH' && command.owner === '@kanjieteam/kjdraw' && Object.hasOwn(args, 'entities')) validateCommandData(args, 'CREATEBATCH');
        if (command.id === 'STRUCTURALEDIT' && command.owner === '@kanjieteam/kjdraw') validateCommandData(args, 'STRUCTURALEDIT');
        if (command.id === 'TEXTEDIT' && command.owner === '@kanjieteam/kjdraw') validateTextEdits(args);
        if (command.id === 'HATCHPATTERN' && command.owner === '@kanjieteam/kjdraw') validateHatchPatternEdits(args);
        if (command.id === 'ROAD_DRAWING_UPDATE' && command.owner === '@kanjieteam/kjdraw') validateCommandData(args, 'ROAD_DRAWING_UPDATE');
        if (command.id === 'GEOLOGY_DRAWING_UPDATE' && command.owner === '@kanjieteam/kjdraw') validateCommandData(args, 'GEOLOGY_DRAWING_UPDATE');
        if ([
            'CONTOUROFFSET',
            'CONTOURBOOLEAN',
            'CONTOURBOUNDARIES'
        ].includes(command.id) && command.owner === '@kanjieteam/kjdraw') validateCommandData(args, command.id);
        if (command.canExecute && !await command.canExecute(context, clone(args))) throw new KJValidationError(`Command is not available: ${command.id}`);
        const scope = createCommandEditScope(context.transaction, command.id);
        const result = await command.execute({
            ...context,
            transaction: scope.transaction
        }, clone(args));
        scope.validate();
        return result;
    }
}
export function registerCoreCommands(registry) {
    const disposers = [];
    disposers.push(registry.register({
        id: 'GEOLOGY_DRAWING_UPDATE',
        title: 'Update geology source facts and drawing',
        transactional: false,
        execute: ({ document, expectedRevision }, args)=>{
            if (!document || expectedRevision === undefined) throw new KJValidationError('GEOLOGY_DRAWING_UPDATE requires a document and expectedRevision');
            if (Object.keys(args).length !== 2 || !Object.hasOwn(args, 'previous') || !Object.hasOwn(args, 'next')) throw new KJValidationError('GEOLOGY_DRAWING_UPDATE requires exactly previous recipe and next source facts');
            return applyGeologyDrawingRevision(document, args.previous, args.next, {
                expectedRevision
            });
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'ROAD_DRAWING_UPDATE',
        title: 'Update road drawing',
        transactional: false,
        execute: ({ document, expectedRevision }, args)=>{
            if (!document) throw new KJValidationError('ROAD_DRAWING_UPDATE requires a document');
            if (Object.keys(args).length !== 2 || !Object.hasOwn(args, 'previous') || !Object.hasOwn(args, 'next')) throw new KJValidationError('ROAD_DRAWING_UPDATE requires exactly previous and next compiled drawings');
            return applyRoadDrawingRevision(document, args.previous, args.next, {
                expectedRevision: expectedRevision ?? document.revision
            });
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'UNDO',
        aliases: [
            'U'
        ],
        title: 'Undo',
        transactional: false,
        execute: (context, args)=>executeHistoryCommand(context, args, 'undo')
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'REDO',
        title: 'Redo',
        transactional: false,
        execute: (context, args)=>executeHistoryCommand(context, args, 'redo')
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'SELECT',
        title: 'Update selection',
        transactional: false,
        execute: ({ sdk, document }, args)=>{
            const selection = sdk.getSelectionManager(document.id)?.active;
            if (!selection) throw new KJValidationError('Selection manager is unavailable');
            const ids = args.ids ?? (args.id == null ? [] : [
                args.id
            ]);
            const operation = String(args.operation ?? 'replace').toLowerCase();
            if (operation === 'replace') selection.replace(ids);
            else if (operation === 'add') selection.add(ids);
            else if (operation === 'remove') selection.remove(ids);
            else if (operation === 'clear') selection.clear();
            else throw new KJValidationError(`Unknown selection operation: ${operation}`);
            return selection.ids;
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'SELECTBYPROPERTY',
        aliases: [
            'QSELECT'
        ],
        title: 'Select entities by property',
        transactional: false,
        execute: ({ sdk, document }, args)=>{
            const selection = sdk.getSelectionManager(document.id)?.active;
            if (!selection) throw new KJValidationError('Selection manager is unavailable');
            const ids = selectEntitiesByProperty(document, {
                property: args.property,
                value: args.value,
                ...args.operator == null ? {} : {
                    operator: args.operator
                }
            });
            const operation = String(args.operation ?? 'replace').toLowerCase();
            if (operation === 'replace') selection.replace(ids);
            else if (operation === 'add') selection.add(ids);
            else if (operation === 'remove') selection.remove(ids);
            else throw new KJValidationError(`Unknown selection operation: ${operation}`);
            return selection.ids;
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'SELECTIONSAVE',
        title: 'Save named selection',
        transactional: false,
        execute: ({ sdk, document }, args)=>{
            const manager = sdk.getSelectionManager(document.id);
            if (!manager) throw new KJValidationError('Selection manager is unavailable');
            return manager.saveNamed(args.name, {
                ids: args.ids ?? manager.active.ids,
                description: args.description
            });
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'SELECTIONRESTORE',
        title: 'Restore named selection',
        transactional: false,
        execute: ({ sdk, document }, args)=>{
            const manager = sdk.getSelectionManager(document.id);
            if (!manager) throw new KJValidationError('Selection manager is unavailable');
            return manager.loadNamed(args.name, {
                append: Boolean(args.append)
            }).ids;
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'CREATE',
        title: 'Create entity',
        execute: ({ document, transaction }, args)=>{
            const type = normalizeName(args.type);
            const payload = {
                ...args.payload ?? {}
            };
            const currentTextStyleId = document.getTable('textStyles')?.currentId;
            if ([
                'TEXT',
                'MTEXT',
                'ATTDEF',
                'ATTRIB'
            ].includes(type) && payload.styleId === undefined && currentTextStyleId) payload.styleId = currentTextStyleId;
            const currentDimensionStyleId = document.getTable('dimensionStyles')?.currentId;
            if (type === 'DIMENSION' && payload.styleId === undefined && currentDimensionStyleId) {
                payload.styleId = currentDimensionStyleId;
                payload.styleName = document.getObject(currentDimensionStyleId)?.name ?? 'STANDARD';
            }
            return transaction.createEntity(type, payload, args.options);
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'CREATEBATCH',
        title: 'Create entity batch',
        execute: (context, args)=>createEntityBatch(context, args)
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'STRUCTURALEDIT',
        title: 'Apply exact structural edit',
        execute: (context, args)=>applyStructuralEdit(context, args)
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'TEXTEDIT',
        title: 'Replace exact annotation text',
        execute: ({ document, transaction }, args)=>applyTextEdits(document, transaction, args)
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'HATCHPATTERN',
        title: 'Replace exact native hatch patterns',
        execute: ({ document, transaction }, args)=>applyHatchPatternEdits(document, transaction, args)
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'ERASE',
        aliases: [
            'DELETE'
        ],
        title: 'Erase objects',
        execute: (context, args)=>eraseEntities(context, args)
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'RESTORE',
        title: 'Restore objects',
        execute: ({ document, transaction }, args)=>compoundRootIds(document, (args.ids ?? [
                args.id
            ]).filter(Boolean).map(String)).map((id)=>transaction.restoreObject(id))
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'PROPERTIES',
        title: 'Update object properties',
        execute: ({ document, transaction }, args)=>{
            validateDrawingPropertiesPatch(document, args.patch);
            if (args.ids == null) {
                assertGenericPropertyBoundary(document, args.id, args.patch);
                const updated = transaction.updateObject(args.id, args.patch);
                if (propertyPatchMayChangeGeometry(args.patch)) refreshAssociativeDimensions(transaction, [
                    updated.id
                ]);
                return updated;
            }
            if (args.id != null) throw new KJValidationError('PROPERTIES accepts either id or ids, not both');
            if (!Array.isArray(args.ids) || !args.ids.length) throw new KJValidationError('Batch PROPERTIES requires at least one entity id');
            if (args.ids.length > 4096) throw new KJValidationError('Batch PROPERTIES supports at most 4096 entities');
            if (!args.patch || !Object.keys(args.patch).length) throw new KJValidationError('Batch PROPERTIES requires a non-empty patch');
            const ids = [
                ...new Set(args.ids.map(String))
            ];
            for (const id of ids){
                const object = document.getObject(id);
                if (!object || object.kind !== 'entity') throw new KJValidationError(`Batch PROPERTIES entity does not exist: ${id}`);
                assertGenericPropertyBoundary(document, id, args.patch);
            }
            const updated = ids.map((id)=>transaction.updateObject(id, args.patch));
            if (propertyPatchMayChangeGeometry(args.patch)) refreshAssociativeDimensions(transaction, ids);
            return updated;
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'SETVAR',
        title: 'Set system variable',
        execute: ({ transaction }, args)=>transaction.setSystemVariable(args.name, args.value)
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'ORTHO',
        title: 'Set orthogonal drafting mode',
        execute: ({ transaction }, args)=>{
            const enabled = !(args.enabled === false || Number(args.enabled) === 0);
            transaction.setSystemVariable('ORTHOMODE', enabled ? 1 : 0);
            if (enabled) transaction.setSystemVariable('POLARMODE', 0);
            return {
                enabled
            };
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'POLAR',
        title: 'Set polar tracking mode',
        execute: ({ document, transaction }, args)=>{
            const enabled = !(args.enabled === false || Number(args.enabled) === 0);
            const angleIncrement = Number(args.angleIncrement ?? document.snapshot().header.systemVariables.POLARANG ?? 45);
            if (!(angleIncrement > 0) || angleIncrement > 180 || !Number.isFinite(angleIncrement)) throw new KJValidationError('POLAR angleIncrement must be a finite number greater than 0 and at most 180 degrees');
            transaction.setSystemVariable('POLARMODE', enabled ? 1 : 0);
            transaction.setSystemVariable('POLARANG', angleIncrement);
            if (enabled) transaction.setSystemVariable('ORTHOMODE', 0);
            return {
                enabled,
                angleIncrement
            };
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'SNAPSETTINGS',
        title: 'Set object snap modes',
        execute: ({ transaction }, args)=>{
            const modes = [
                ...new Set((args.modes ?? []).map((value)=>String(value).toLowerCase()))
            ];
            for (const mode of modes)if (!KJ_SNAP_MODES.includes(mode)) throw new KJValidationError(`Unsupported snap mode: ${mode}`);
            const radius = Number(args.radius ?? 12);
            if (!(radius > 0) || !Number.isFinite(radius)) throw new KJValidationError('Snap radius must be a positive finite number');
            transaction.setSystemVariable('OSMODE', modes);
            transaction.setSystemVariable('APERTURE', radius);
            return {
                modes,
                radius
            };
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'LAYERNEW',
        title: 'Create layer',
        execute: ({ document, transaction }, args)=>{
            const name = normalizeLayerName(args.name);
            if (findTableRecord(document, 'layers', name)) throw new KJValidationError(`Layer already exists: ${name}`);
            const layer = transaction.upsertTableRecord('layers', {
                name,
                type: 'LAYER',
                payload: normalizeLayerPatch(document, {
                    color: args.color ?? 7,
                    trueColor: args.trueColor ?? null,
                    linetypeId: args.linetypeId ?? document.snapshot().tables.linetypes.currentId,
                    lineweight: args.lineweight ?? -1,
                    visible: args.visible !== false,
                    frozen: Boolean(args.frozen),
                    locked: Boolean(args.locked),
                    plottable: args.plottable !== false
                })
            });
            if (args.current === true) transaction.setCurrentTableRecord('layers', layer.id);
            return layer;
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'LAYERCURRENT',
        title: 'Set current layer',
        execute: ({ document, transaction }, args)=>transaction.setCurrentTableRecord('layers', resolveTableRecord(document, 'layers', args.id ?? args.name).id)
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'LAYERUPDATE',
        title: 'Update layer',
        execute: ({ document, transaction }, args)=>{
            const record = resolveTableRecord(document, 'layers', args.id ?? args.name);
            const name = args.newName == null ? String(record.name ?? '') : normalizeLayerName(args.newName);
            if (String(record.name).toUpperCase() === '0' && name.toUpperCase() !== '0') throw new KJValidationError('Layer 0 cannot be renamed');
            const duplicate = findTableRecord(document, 'layers', name);
            if (duplicate && duplicate.id !== record.id) throw new KJValidationError(`Layer already exists: ${name}`);
            const patch = normalizeLayerPatch(document, args.patch?.payload ?? args.patch ?? {});
            const updated = transaction.updateObject(record.id, {
                name,
                payload: patch
            });
            if (args.current === true) transaction.setCurrentTableRecord('layers', record.id);
            return updated;
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'LAYERDELETE',
        title: 'Delete layer',
        execute: ({ document, transaction }, args)=>transaction.removeTableRecord('layers', resolveTableRecord(document, 'layers', args.id ?? args.name).id)
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'BLOCKCREATE',
        aliases: [
            'BLOCK',
            'B'
        ],
        title: 'Create block definition',
        execute: (context, args)=>createBlockDefinition(context, args)
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'BLOCKINSERT',
        aliases: [
            'INSERT'
        ],
        title: 'Insert block reference',
        execute: ({ document, transaction }, args)=>{
            const record = resolveTableRecord(document, 'blockRecords', args.blockRecordId ?? args.id ?? args.name);
            if (record.payload?.isSpace) throw new KJValidationError('Model and paper spaces cannot be inserted as blocks');
            if (args.attributes != null) throw new KJValidationError('BLOCKINSERT uses attributeValues for native instance attributes');
            const result = createNativeBlockInsert(transaction, record.id, args);
            assertBlockGraph(transaction, record.id, args);
            return result.instance;
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'COMPONENTSEARCH',
        title: 'Search component library',
        transactional: false,
        execute: (_context, args)=>searchComponentCatalog({
                query: args.query,
                category: args.category,
                locale: args.locale,
                limit: args.limit,
                cursor: args.cursor
            })
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'COMPONENTINSERT',
        title: 'Insert library component',
        execute: ({ document, transaction }, args)=>insertCatalogComponent(document, transaction, {
                componentId: args.componentId,
                version: args.version,
                units: args.units,
                parameters: args.parameters,
                position: args.position,
                scale: args.scale,
                rotation: args.rotation,
                layerId: args.layerId,
                ownerId: args.ownerId,
                maxDefinitionEntities: args.maxDefinitionEntities,
                identity: args.identity
            })
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'BLOCKINSTANCEUPDATE',
        title: 'Update one block instance',
        execute: (context, args)=>updateBlockInstance(context, args)
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'BLOCKDEFINITIONUPDATE',
        title: 'Update shared block definition',
        execute: (context, args)=>updateBlockDefinition(context, args)
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'XREFATTACH',
        aliases: [
            'XATTACH'
        ],
        title: 'Attach local external reference',
        execute: ({ transaction }, args)=>{
            const id = String(args.id ?? args.name ?? '').trim();
            if (!id) throw new KJValidationError('External reference id is required');
            const source = normalizeExternalReferenceSource(args.source ?? args);
            return transaction.putResource('externalReferences', id, {
                id,
                name: String(args.name ?? id),
                source,
                referenceType: String(args.referenceType ?? 'overlay').toLowerCase(),
                insertionPoint: vec3(args.insertionPoint ?? [
                    0,
                    0,
                    0
                ], 'insertionPoint'),
                scale: normalizeXrefScale(args.scale),
                rotation: Number(args.rotation ?? 0),
                sha256: args.sha256 == null ? null : String(args.sha256).toLowerCase(),
                status: 'unresolved'
            });
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'XREFRELOAD',
        title: 'Update local external reference status',
        execute: ({ document, transaction }, args)=>{
            const id = String(args.id ?? '');
            const current = document.snapshot().resources.externalReferences?.[id];
            if (!current) throw new KJValidationError(`External reference does not exist: ${id}`);
            return transaction.putResource('externalReferences', id, {
                ...current,
                sha256: args.sha256 == null ? current.sha256 : String(args.sha256).toLowerCase(),
                status: String(args.status ?? 'loaded').toLowerCase(),
                checkedAt: args.checkedAt ?? null
            });
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'XREFDETACH',
        aliases: [
            'XDETACH'
        ],
        title: 'Detach external reference',
        execute: ({ transaction }, args)=>transaction.removeResource('externalReferences', String(args.id ?? ''))
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'DESIGNCREATE',
        title: 'Bind design parameters to existing geometry',
        execute: ({ document, transaction }, args)=>createDesignRelations(document, transaction, args.name, args.definition, args.id)
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'DESIGNUPDATE',
        title: 'Update design parameters and dependent geometry',
        execute: ({ document, transaction }, args)=>updateDesignRelations(document, transaction, args.id, args.parameters)
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'DESIGNDELETE',
        title: 'Remove design parameters and keep current geometry',
        execute: ({ document, transaction }, args)=>deleteDesignRelations(document, transaction, args.id)
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'GROUP',
        aliases: [
            'G'
        ],
        title: 'Create object group',
        execute: ({ document, transaction }, args)=>createObjectGroup(document, transaction, args)
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'HATCH',
        aliases: [
            'H'
        ],
        title: 'Create hatch',
        execute: ({ transaction }, args)=>transaction.createEntity('HATCH', {
                boundaryLoops: args.boundaryLoops,
                patternName: args.patternName ?? 'SOLID',
                patternScale: args.patternScale ?? 1,
                patternAngle: args.patternAngle ?? 0,
                solid: args.solid,
                layerId: args.layerId
            }, {
                ownerId: args.ownerId
            })
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'HATCHEDIT',
        title: 'Edit hatch boundary islands and pattern',
        execute: ({ document, transaction }, args)=>editHatch(document, transaction, args.id, {
                operation: String(args.operation ?? '').toLowerCase(),
                loopIndex: args.loopIndex,
                vertices: args.vertices,
                sourceIds: args.sourceIds,
                patternScale: args.patternScale,
                patternAngle: args.patternAngle
            })
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'LEADER',
        aliases: [
            'LE'
        ],
        title: 'Create leader annotation',
        execute: ({ document, transaction }, args)=>createLeaderAnnotation(document, transaction, args)
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'LEADEREDIT',
        title: 'Edit leader annotation',
        execute: ({ document, transaction }, args)=>editLeaderAnnotation(document, transaction, args)
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'LINETYPE',
        aliases: [
            'LT'
        ],
        title: 'Create or update linetype',
        execute: ({ transaction }, args)=>transaction.upsertTableRecord('linetypes', {
                name: args.name,
                type: 'LINETYPE',
                payload: {
                    description: args.description ?? '',
                    pattern: clone(args.pattern ?? [])
                }
            })
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'TEXTSTYLE',
        aliases: [
            'STYLE'
        ],
        title: 'Create or update text style',
        execute: ({ document, transaction }, args)=>{
            const operation = String(args.operation ?? 'upsert').toLowerCase();
            if (operation === 'set-current') return transaction.setCurrentTableRecord('textStyles', resolveTableRecord(document, 'textStyles', args.id ?? args.name).id);
            if (![
                'upsert',
                'create',
                'update'
            ].includes(operation)) throw new KJValidationError(`Unsupported text style operation: ${operation}`);
            const source = clone(args.properties ?? args.payload ?? {});
            if (!source || typeof source !== 'object' || Array.isArray(source)) throw new KJValidationError('Text style properties must be an object');
            for (const key of [
                'fontFamily',
                'fontFile',
                'bigFontFile',
                'fixedHeight',
                'widthFactor',
                'obliqueAngle'
            ])if (Object.hasOwn(args, key)) source[key] = args[key];
            const boundedText = (key, maximum)=>{
                if (!Object.hasOwn(source, key)) return;
                const value = source[key] == null ? '' : String(source[key]).trim();
                if (key !== 'fontFamily' && !value) {
                    source[key] = null;
                    return;
                }
                if (!value || value.length > maximum || /[\u0000-\u001f\u007f]/.test(value)) throw new KJValidationError(`Text style ${key} must be bounded printable text`);
                if (key !== 'fontFamily' && /^(?:data|https?):/i.test(value)) throw new KJValidationError(`Text style ${key} must be a local font reference, not embedded or remote data`);
                source[key] = value;
            };
            boundedText('fontFamily', 256);
            boundedText('fontFile', 512);
            boundedText('bigFontFile', 512);
            for (const key of [
                'fixedHeight',
                'widthFactor',
                'obliqueAngle'
            ]){
                if (!Object.hasOwn(source, key)) continue;
                const value = Number(source[key]);
                if (!Number.isFinite(value) || Math.abs(value) > 1e12) throw new KJValidationError(`Text style ${key} is outside its supported range`);
                source[key] = value;
            }
            if (source.fixedHeight !== undefined && Number(source.fixedHeight) < 0) throw new KJValidationError('Text style fixed height must be non-negative');
            if (source.widthFactor !== undefined && Number(source.widthFactor) <= 0) throw new KJValidationError('Text style width factor must be positive');
            if (source.obliqueAngle !== undefined && Math.abs(Number(source.obliqueAngle)) >= Math.PI / 2) throw new KJValidationError('Text style oblique angle must be less than 90 degrees');
            const table = document.getTable('textStyles');
            if (!table) throw new KJValidationError('Text style table is unavailable');
            const requestedName = String(args.newName ?? args.name ?? '').trim();
            let record;
            if (operation === 'update') {
                const target = resolveTableRecord(document, 'textStyles', args.id ?? args.name);
                const name = requestedName || target.name || '';
                if (table.records.some((item)=>item.id !== target.id && normalizeName(item.name) === normalizeName(name))) throw new KJValidationError(`Text style name already exists: ${name}`);
                record = transaction.updateObject(target.id, {
                    name,
                    payload: {
                        ...clone(target.payload),
                        ...source
                    }
                });
            } else {
                if (!requestedName) throw new KJValidationError('Text style name is required');
                const existing = table.records.find((item)=>normalizeName(item.name) === normalizeName(requestedName));
                if (operation === 'create' && existing) throw new KJValidationError(`Text style name already exists: ${requestedName}`);
                const defaults = {
                    fontFamily: 'sans-serif',
                    fontFile: null,
                    bigFontFile: null,
                    fixedHeight: 0,
                    widthFactor: 1,
                    obliqueAngle: 0
                };
                record = transaction.upsertTableRecord('textStyles', {
                    name: requestedName,
                    type: 'TEXT_STYLE',
                    payload: {
                        ...defaults,
                        ...existing ? clone(existing.payload) : {},
                        ...source
                    }
                });
            }
            return args.current === true ? transaction.setCurrentTableRecord('textStyles', record.id) : record;
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'DIMSTYLE',
        aliases: [
            'D'
        ],
        title: 'Create or update dimension style',
        execute: ({ document, transaction }, args)=>{
            const operation = String(args.operation ?? 'upsert').toLowerCase();
            if (operation === 'set-current') return transaction.setCurrentTableRecord('dimensionStyles', resolveTableRecord(document, 'dimensionStyles', args.id ?? args.name).id);
            if (![
                'upsert',
                'create',
                'update'
            ].includes(operation)) throw new KJValidationError(`Unsupported dimension style operation: ${operation}`);
            const source = clone(args.properties ?? args.payload ?? {});
            if (!source || typeof source !== 'object' || Array.isArray(source)) throw new KJValidationError('Dimension style properties must be an object');
            if (Object.hasOwn(source, 'precision')) {
                if (Object.hasOwn(source, 'decimalPlaces') && Number(source.precision) !== Number(source.decimalPlaces)) throw new KJValidationError('Dimension style precision conflicts with decimalPlaces');
                source.decimalPlaces = source.precision;
                delete source.precision;
            }
            const numeric = (key, minimum, inclusive)=>{
                if (!Object.hasOwn(source, key)) return;
                const value = Number(source[key]);
                if (!Number.isFinite(value) || value > 1e12 || (inclusive ? value < minimum : value <= minimum)) throw new KJValidationError(`Dimension style ${key} is outside its supported range`);
                source[key] = value;
            };
            numeric('overallScale', 0, false);
            numeric('textHeight', 0, false);
            numeric('arrowSize', 0, false);
            numeric('extensionOffset', 0, true);
            numeric('extensionBeyond', 0, true);
            if (Object.hasOwn(source, 'decimalPlaces')) {
                const precision = Number(source.decimalPlaces);
                if (!Number.isInteger(precision) || precision < 0 || precision > 8) throw new KJValidationError('Dimension style precision must be an integer from 0 to 8');
                source.decimalPlaces = precision;
            }
            const table = document.getTable('dimensionStyles');
            if (!table) throw new KJValidationError('Dimension style table is unavailable');
            const requestedName = String(args.newName ?? args.name ?? '').trim();
            let record;
            if (operation === 'update') {
                const target = resolveTableRecord(document, 'dimensionStyles', args.id ?? args.name);
                const name = requestedName || target.name || '';
                const conflict = table.records.find((item)=>item.id !== target.id && normalizeName(item.name) === normalizeName(name));
                if (conflict) throw new KJValidationError(`Dimension style name already exists: ${name}`);
                record = transaction.updateObject(target.id, {
                    name,
                    payload: {
                        ...clone(target.payload),
                        ...source
                    }
                });
            } else {
                if (!requestedName) throw new KJValidationError('Dimension style name is required');
                const existing = table.records.find((item)=>normalizeName(item.name) === normalizeName(requestedName));
                if (operation === 'create' && existing) throw new KJValidationError(`Dimension style name already exists: ${requestedName}`);
                record = transaction.upsertTableRecord('dimensionStyles', {
                    name: requestedName,
                    type: 'DIM_STYLE',
                    payload: existing ? {
                        ...clone(existing.payload),
                        ...source
                    } : source
                });
            }
            return args.current === true ? transaction.setCurrentTableRecord('dimensionStyles', record.id) : record;
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'UCS',
        title: 'Create, update or activate UCS',
        execute: ({ document, transaction }, args)=>{
            if (String(args.operation ?? 'upsert').toLowerCase() === 'set-current') return transaction.setCurrentTableRecord('ucs', resolveTableRecord(document, 'ucs', args.id ?? args.name).id);
            return transaction.upsertTableRecord('ucs', {
                name: args.name,
                type: 'UCS',
                payload: {
                    origin: args.origin ?? [
                        0,
                        0,
                        0
                    ],
                    xAxis: args.xAxis ?? [
                        1,
                        0,
                        0
                    ],
                    yAxis: args.yAxis ?? [
                        0,
                        1,
                        0
                    ]
                }
            });
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'LAYOUT',
        title: 'Create or activate layout',
        execute: ({ document, transaction }, args)=>{
            const operation = String(args.operation ?? 'create').toLowerCase();
            if (operation === 'create') return transaction.createLayout(args);
            if (operation === 'set-current') return transaction.setActiveLayout(resolveLayout(document, args.id ?? args.name).id);
            if (operation === 'update') {
                const layout = resolveLayout(document, args.id ?? args.name);
                return transaction.updateObject(layout.id, {
                    name: args.newName ?? layout.name,
                    payload: clone(args.patch ?? {})
                });
            }
            throw new KJValidationError(`Unsupported layout operation: ${operation}`);
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'VIEWPORT',
        aliases: [
            'MVIEW'
        ],
        title: 'Create paper-space viewport',
        execute: ({ document, transaction }, args)=>{
            const operation = String(args.operation ?? 'create').toLowerCase();
            if (operation === 'update') {
                const viewport = requiredEntity(document, args.id);
                if (viewport.type !== 'VIEWPORT') throw new KJValidationError(`Entity is not a viewport: ${args.id}`);
                return transaction.updateObject(viewport.id, {
                    payload: clone(args.patch ?? {})
                });
            }
            const layout = resolveLayout(document, args.layoutId ?? args.layoutName ?? document.spaces.activeLayoutId);
            const ownerId = args.ownerId ?? layout.payload.blockRecordId;
            const viewport = transaction.createEntity('VIEWPORT', {
                center: args.center,
                width: args.width,
                height: args.height,
                viewCenter: args.viewCenter ?? [
                    0,
                    0,
                    0
                ],
                viewHeight: args.viewHeight,
                twistAngle: args.twistAngle ?? 0,
                frozenLayerIds: args.frozenLayerIds ?? [],
                layerId: args.layerId
            }, {
                ownerId
            });
            transaction.updateObject(layout.id, {
                payload: {
                    viewportIds: [
                        ...layout.payload.viewportIds ?? [],
                        viewport.id
                    ]
                }
            });
            return viewport;
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'PLOTSETUP',
        aliases: [
            'PAGESETUP'
        ],
        title: 'Configure layout plotting',
        execute: ({ document, transaction }, args)=>{
            const layout = resolveLayout(document, args.layoutId ?? args.layoutName ?? document.spaces.activeLayoutId);
            if (args.dxf !== undefined) {
                validatePlotSettings(args.dxf);
                if (args.settings !== undefined) throw new KJValidationError('PLOTSETUP cannot mix dxf and native settings');
                const settings = {
                    ...layout.payload.dxfPlotSettings,
                    ...args.dxf
                };
                const changed = Object.keys(args.dxf);
                if (settings.plotType === 4 && changed.some((key)=>[
                        'plotType',
                        'windowMinX',
                        'windowMinY',
                        'windowMaxX',
                        'windowMaxY'
                    ].includes(key))) {
                    const { windowMinX: x0, windowMinY: y0, windowMaxX: x1, windowMaxY: y1 } = settings;
                    if (![
                        x0,
                        y0,
                        x1,
                        y1
                    ].every((value)=>typeof value === 'number' && Number.isFinite(value)) || !(x1 > x0 && y1 > y0)) throw new KJValidationError('Plot window requires four finite coordinates and positive width and height');
                }
                if (settings.plotType === 3 && changed.some((key)=>key === 'plotType' || key === 'viewName')) {
                    const viewName = settings.viewName?.trim();
                    if (!viewName) throw new KJValidationError('Named-view plotting requires a view name');
                    const views = document.getTable('views')?.records.filter((record)=>normalizeName(record.name) === normalizeName(viewName)) ?? [];
                    if (views.length !== 1) throw new KJValidationError(views.length ? `Named view is ambiguous: ${viewName}` : `Named view does not exist: ${viewName}`);
                }
                const geometryFields = [
                    'paperWidth',
                    'paperHeight',
                    'paperUnits',
                    'marginLeft',
                    'marginBottom',
                    'originX',
                    'originY'
                ];
                const paper = layout.payload.paper && typeof layout.payload.paper === 'object' ? layout.payload.paper : {};
                const refreshLimits = layout.payload.blockRecordId !== document.spaces.modelSpaceId && changed.some((key)=>geometryFields.includes(key));
                const currentGeometry = layout.payload.dxfLayoutGeometry;
                const dxfLayoutGeometry = refreshLimits ? {
                    limits: paperLimitsFromPlotSettings({
                        ...settings,
                        paperWidth: settings.paperWidth ?? Number(paper.width),
                        paperHeight: settings.paperHeight ?? Number(paper.height)
                    }),
                    extents: currentGeometry?.extents ?? null
                } : currentGeometry;
                return transaction.updateObject(layout.id, {
                    payload: {
                        dxfPlotSettings: settings,
                        ...dxfLayoutGeometry === undefined ? {} : {
                            dxfLayoutGeometry
                        }
                    }
                });
            }
            const settings = normalizePlotSettings(args.settings ?? args);
            if (settings.plotStyleId && !document.snapshot().resources.plotStyles?.[settings.plotStyleId]) throw new KJValidationError(`Plot style does not exist: ${settings.plotStyleId}`);
            return transaction.updateObject(layout.id, {
                payload: {
                    plotSettings: settings
                }
            });
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'PLOTSTYLE',
        title: 'Create or update plot style',
        execute: ({ transaction }, args)=>{
            const id = String(args.id ?? args.name ?? '').trim();
            if (!id) throw new KJValidationError('Plot style id is required');
            return transaction.putResource('plotStyles', id, {
                id,
                name: String(args.name ?? id),
                mode: String(args.mode ?? 'color-dependent'),
                mappings: clone(args.mappings ?? {})
            });
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'SEARCH',
        aliases: [
            'FIND'
        ],
        title: 'Search drawing information',
        transactional: false,
        execute: ({ document }, args)=>searchDocument(document, args)
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'COMPARE',
        aliases: [
            'DWGCOMPARE'
        ],
        title: 'Compare drawings by CAD handle',
        transactional: false,
        execute: ({ document }, args)=>compareDocuments(document, args.otherDocument ?? args.other)
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    for (const [id, method, title] of [
        [
            'SOLIDBOX',
            'box',
            'Create authoritative box'
        ],
        [
            'SOLIDCYLINDER',
            'cylinder',
            'Create authoritative cylinder'
        ],
        [
            'SOLIDCONE',
            'cone',
            'Create authoritative cone'
        ],
        [
            'SOLIDSPHERE',
            'sphere',
            'Create authoritative sphere'
        ],
        [
            'SOLIDSWEEP',
            'sweep',
            'Sweep authoritative solid'
        ],
        [
            'SOLIDLOFT',
            'loft',
            'Loft authoritative solid'
        ]
    ])disposers.push(registry.register({
        id,
        title,
        execute: (context, args)=>createAuthoritativeSolid(context, args, method)
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'SOLIDTRANSFORM',
        title: 'Transform authoritative solid',
        execute: ({ sdk, document, transaction }, args)=>{
            const entity = requiredSolidEntity(document, args.id), source = openSolid(sdk, entity), result = source.transform(args.matrix);
            try {
                return transaction.updateObject(entity.id, {
                    payload: solidPayload(result, {
                        layerId: entity.payload.layerId
                    })
                });
            } finally{
                result.close();
                source.close();
            }
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'SOLIDBOOLEAN',
        title: 'Boolean authoritative solids',
        execute: ({ sdk, document, transaction }, args)=>{
            const first = requiredSolidEntity(document, args.firstId), second = requiredSolidEntity(document, args.secondId), a = openSolid(sdk, first), b = openSolid(sdk, second), result = a.boolean(b, args.operation ?? 'union');
            try {
                const created = transaction.createEntity('SOLID3D', solidPayload(result, {
                    layerId: args.layerId ?? first.payload.layerId
                }), {
                    ownerId: args.ownerId ?? first.ownerId
                });
                if (args.eraseSources !== false) {
                    transaction.eraseObject(first.id);
                    transaction.eraseObject(second.id);
                }
                return created;
            } finally{
                result.close();
                a.close();
                b.close();
            }
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'SOLIDVALIDATE',
        title: 'Validate authoritative solid',
        transactional: false,
        execute: ({ sdk, document }, args)=>{
            const entity = requiredSolidEntity(document, args.id), solid = openSolid(sdk, entity);
            try {
                solid.validate();
                return solid.serialize().validation;
            } finally{
                solid.close();
            }
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'SOLIDVOLUME',
        title: 'Measure authoritative solid volume',
        transactional: false,
        execute: ({ sdk, document }, args)=>{
            const entity = requiredSolidEntity(document, args.id), solid = openSolid(sdk, entity);
            try {
                return {
                    id: entity.id,
                    volume: solid.volume,
                    kernelAuthority: 'kjcore-rust-wasm'
                };
            } finally{
                solid.close();
            }
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'MOVE',
        aliases: [
            'M'
        ],
        title: 'Move objects',
        execute: (context, args)=>transformExisting(context, args, moveMatrix(args))
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'ROTATE',
        aliases: [
            'RO'
        ],
        title: 'Rotate objects',
        execute: (context, args)=>transformExisting(context, args, rotationAround3(commandAngle(args), vec2(args.center ?? args.basePoint ?? [
                0,
                0
            ])))
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'SCALE',
        aliases: [
            'SC'
        ],
        title: 'Scale objects',
        execute: (context, args)=>{
            const factor = Number(args.factor);
            if (!Number.isFinite(factor) || factor === 0) throw new KJValidationError('Scale factor must be a finite non-zero number');
            return transformExisting(context, args, scaleAround3(factor, factor, vec2(args.center ?? args.basePoint ?? [
                0,
                0
            ])));
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'COPY',
        aliases: [
            'CO',
            'CP'
        ],
        title: 'Copy objects',
        execute: (context, args)=>copyEntities(context, args, moveMatrix(args), 'COPY')
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'MIRROR',
        aliases: [
            'MI'
        ],
        title: 'Mirror objects',
        execute: (context, args)=>{
            rejectAttachedReorganization(context.document, args, 'MIRROR');
            const mirror = lineReflection(args.lineStart ?? args.start, args.lineEnd ?? args.end);
            const ids = entityIds(args);
            if (args.eraseSource) requireSelectedAssociativeDimensions(context.document, ids, 'MIRROR');
            const copies = copyEntities(context, args, mirror.matrix, 'MIRROR', mirror.place);
            if (args.eraseSource) {
                const replacements = new Map(copies.flatMap((copy)=>{
                    const copiedFromId = copy.source?.copiedFromId;
                    return copiedFromId == null ? [] : [
                        [
                            String(copiedFromId),
                            copy.id
                        ]
                    ];
                }));
                for (const id of ids)context.transaction.eraseObject(id);
                replaceCopiedMemberships(context.transaction, replacements);
            }
            return copies;
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'ARRAYRECT',
        aliases: [
            'ARRAYRECTANGULAR'
        ],
        title: 'Rectangular array',
        execute: (context, args)=>rectangularArray(context, args)
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'ARRAYPOLAR',
        aliases: [
            'POLARARRAY'
        ],
        title: 'Polar array',
        execute: (context, args)=>polarArray(context, args)
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'CONTOUROFFSET',
        title: 'Offset closed planar contours',
        transactional: false,
        execute: ({ sdk, document, expectedRevision, author, commandEnvelope }, args)=>{
            if (!document || expectedRevision === undefined || args.expectedRevision !== expectedRevision) throw new KJValidationError('CONTOUROFFSET requires matching explicit expectedRevision in context and arguments');
            if (args.operation !== undefined && args.operation !== 'offset') throw new KJValidationError('CONTOUROFFSET operation must be offset');
            return applyPlanarContourEdit(document, {
                ...args,
                operation: 'offset'
            }, {
                ...sdk?.contourBackend,
                author,
                ...commandEnvelope ? {
                    commandEnvelope: {
                        id: commandEnvelope.id,
                        schema: commandEnvelope.schema,
                        schemaVersion: commandEnvelope.schemaVersion,
                        origin: commandEnvelope.origin
                    }
                } : {}
            });
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'CONTOURBOUNDARIES',
        title: 'Create reviewed planar boundaries',
        transactional: false,
        execute: ({ sdk, document, expectedRevision, author, commandEnvelope }, args)=>{
            if (!document || expectedRevision === undefined || args.expectedRevision !== expectedRevision) throw new KJValidationError('CONTOURBOUNDARIES requires matching explicit expectedRevision in context and arguments');
            return applyPlanarBoundaryExtraction(document, args, {
                ...sdk?.contourBackend,
                author,
                ...commandEnvelope ? {
                    commandEnvelope: {
                        id: commandEnvelope.id,
                        schema: commandEnvelope.schema,
                        schemaVersion: commandEnvelope.schemaVersion,
                        origin: commandEnvelope.origin
                    }
                } : {}
            });
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'CONTOURBOOLEAN',
        title: 'Combine closed planar contours',
        transactional: false,
        execute: ({ sdk, document, expectedRevision, author, commandEnvelope }, args)=>{
            if (!document || expectedRevision === undefined || args.expectedRevision !== expectedRevision) throw new KJValidationError('CONTOURBOOLEAN requires matching explicit expectedRevision in context and arguments');
            if (![
                'union',
                'intersection',
                'difference'
            ].includes(args.operation)) throw new KJValidationError('CONTOURBOOLEAN operation must be union, intersection or difference');
            return applyPlanarContourEdit(document, args, {
                ...sdk?.contourBackend,
                author,
                ...commandEnvelope ? {
                    commandEnvelope: {
                        id: commandEnvelope.id,
                        schema: commandEnvelope.schema,
                        schemaVersion: commandEnvelope.schemaVersion,
                        origin: commandEnvelope.origin
                    }
                } : {}
            });
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'OFFSET',
        aliases: [
            'O'
        ],
        title: 'Offset entity',
        execute: ({ document, transaction }, args)=>{
            const entity = requiredEntity(document, args.id);
            if (args.resultId != null && (typeof args.resultId !== 'string' || !args.resultId || document.getObject(args.resultId))) throw new KJValidationError('OFFSET resultId must be one new nonempty entity ID');
            return createDerived(transaction, entity, entity.type, {
                ...offsetEntityPayload(entity, args.distance, args),
                ...clone(args.payloadPatch ?? {})
            }, args.resultId);
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'BREAK',
        aliases: [
            'BR'
        ],
        title: 'Break entity',
        execute: ({ document, transaction }, args)=>{
            const entity = requiredEntity(document, args.id);
            if (args.toleranceMode !== undefined && args.toleranceMode !== 'entity-default') throw new KJValidationError('BREAK toleranceMode must be entity-default');
            if (entity.type === 'SPLINE' && Object.keys(args).some((key)=>![
                    'id',
                    'point',
                    'firstPoint',
                    'secondPoint',
                    'points',
                    'parameter',
                    'parameters',
                    'tolerance',
                    'toleranceMode'
                ].includes(key))) throw new KJValidationError('SPLINE BREAK contains unsupported command arguments');
            const options = args.toleranceMode === 'entity-default' && args.tolerance === undefined && entity.type !== 'SPLINE' ? {
                ...args,
                tolerance: 0.1
            } : args;
            const pieces = breakEntityPayloads(entity, options);
            if (pieces.length !== 2) throw new KJValidationError('BREAK requires two deterministic native pieces');
            if (pieces.every((piece)=>piece.type === entity.type)) {
                const leading = transaction.updateObject(entity.id, {
                    payload: pieces[0].payload
                });
                const trailing = createDerived(transaction, entity, pieces[1].type, pieces[1].payload);
                let polylineVertexMap;
                if ([
                    'LWPOLYLINE',
                    'POLYLINE'
                ].includes(entity.type)) {
                    const rawPoints = args.points ?? [
                        args.firstPoint ?? args.point,
                        args.secondPoint
                    ].filter((value)=>value != null);
                    const firstSegment = resolvePolylineEditLocation(entity, {
                        operation: 'INSERT',
                        point: rawPoints[0]
                    }).segmentIndex;
                    const vertices = entity.payload.vertices;
                    polylineVertexMap = new Map();
                    if (entity.payload.closed === true) {
                        const secondSegment = resolvePolylineEditLocation(entity, {
                            operation: 'INSERT',
                            point: rawPoints[1]
                        }).segmentIndex;
                        let sourceIndex = (firstSegment + 1) % vertices.length, targetIndex = 1;
                        while(true){
                            polylineVertexMap.set(sourceIndex, {
                                entityId: leading.id,
                                vertexIndex: targetIndex++
                            });
                            if (sourceIndex === secondSegment) break;
                            sourceIndex = (sourceIndex + 1) % vertices.length;
                        }
                        sourceIndex = (secondSegment + 1) % vertices.length;
                        targetIndex = 1;
                        while(!polylineVertexMap.has(sourceIndex)){
                            polylineVertexMap.set(sourceIndex, {
                                entityId: trailing.id,
                                vertexIndex: targetIndex++
                            });
                            sourceIndex = (sourceIndex + 1) % vertices.length;
                        }
                    } else {
                        for(let index = 0; index < vertices.length; index += 1)polylineVertexMap.set(index, index <= firstSegment ? {
                            entityId: leading.id,
                            vertexIndex: index
                        } : {
                            entityId: trailing.id,
                            vertexIndex: index - firstSegment
                        });
                    }
                }
                migrateBreakDimensionAssociations(transaction, entity.id, trailing.id, polylineVertexMap);
                refreshAssociativeDimensions(transaction, [
                    leading.id,
                    trailing.id
                ]);
                replaceEntityMemberships(transaction, [
                    entity.id
                ], [
                    leading.id,
                    trailing.id
                ]);
                return [
                    leading,
                    trailing
                ];
            }
            transaction.eraseObject(entity.id);
            const derived = pieces.map((piece)=>createDerived(transaction, entity, piece.type, piece.payload));
            migrateCircleBreakDimensionAssociations(transaction, entity.id, derived);
            refreshAssociativeDimensions(transaction, derived.map((piece)=>piece.id));
            replaceEntityMemberships(transaction, [
                entity.id
            ], derived.map((piece)=>piece.id));
            return derived;
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'JOIN',
        aliases: [
            'J'
        ],
        title: 'Join entities',
        execute: ({ document, transaction }, args)=>{
            const rawIds = args.ids ?? (args.id == null ? [] : [
                args.id
            ]);
            if (!Array.isArray(rawIds) || rawIds.length < 2) throw new KJValidationError('JOIN requires at least two entity ids');
            const ids = rawIds.map(String);
            if (new Set(ids).size !== ids.length) throw new KJValidationError('JOIN entity ids must be unique');
            const primaryId = String(args.id ?? ids[0]);
            if (!ids.includes(primaryId)) throw new KJValidationError('JOIN primary entity must be included in ids');
            const entities = ids.map((id)=>requiredEntity(document, id));
            if (entities.some((entity)=>entity.ownerId !== entities[0].ownerId)) throw new KJValidationError('JOIN entities must share one drawing space');
            rejectAttachedReorganization(document, {
                ids
            }, 'JOIN');
            const result = joinEntityPayloads(entities, {
                tolerance: args.tolerance,
                primaryId
            });
            for (const entity of entities)requireAssociativeDimensionSourceIdentity(transaction, entity.id, 'JOIN');
            const primary = entities.find((entity)=>entity.id === primaryId);
            let joined;
            if (result.type === primary.type) joined = transaction.updateObject(primary.id, {
                payload: result.payload
            });
            else joined = createDerived(transaction, primary, result.type, result.payload);
            for (const entity of entities)if (entity.id !== joined.id) transaction.eraseObject(entity.id);
            replaceEntityMemberships(transaction, ids, [
                joined.id
            ]);
            return joined;
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'EXPLODE',
        aliases: [
            'X'
        ],
        title: 'Explode entity',
        execute: ({ document, transaction }, args)=>{
            const entity = requiredEntity(document, args.id), pieces = explodeEntity(entity);
            requireAssociativeDimensionSourceIdentity(transaction, entity.id, 'EXPLODE');
            transaction.eraseObject(entity.id);
            const derived = pieces.map((piece)=>createDerived(transaction, entity, piece.type, piece.payload));
            replaceEntityMemberships(transaction, [
                entity.id
            ], derived.map((piece)=>piece.id));
            return derived;
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'TRIM',
        aliases: [
            'TR'
        ],
        title: 'Trim entity',
        execute: ({ document, transaction }, args)=>{
            const entity = requiredEntity(document, args.id), boundaries = requiredBoundaries(document, args.boundaryIds, entity.id);
            if (entity.type === 'SPLINE' && Object.keys(args).some((key)=>![
                    'id',
                    'boundaryIds',
                    'pickPoint',
                    'pickParameter',
                    'tolerance'
                ].includes(key))) throw new KJValidationError('SPLINE TRIM contains unsupported command arguments');
            const pieces = trimEntityPayloads(entity, boundaries, args.pickPoint, args);
            const first = pieces[0];
            if (!first) throw new KJValidationError('Trim must retain a non-empty entity');
            if (pieces.length !== 1 || first.type !== entity.type || entity.type === 'LWPOLYLINE' || entity.type === 'POLYLINE') requireAssociativeDimensionSourceIdentity(transaction, entity.id, 'TRIM');
            let primary;
            if (first.type === entity.type) primary = transaction.updateObject(entity.id, {
                payload: first.payload
            });
            else {
                transaction.eraseObject(entity.id);
                primary = createDerived(transaction, entity, first.type, first.payload);
            }
            const retainedIds = [
                primary.id
            ];
            for (const piece of pieces.slice(1))retainedIds.push(createDerived(transaction, entity, piece.type, piece.payload).id);
            replaceEntityMemberships(transaction, [
                entity.id
            ], retainedIds);
            if (primary.id === entity.id) refreshAssociativeDimensions(transaction, [
                entity.id
            ]);
            return primary;
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'EXTEND',
        aliases: [
            'EX'
        ],
        title: 'Extend entity',
        execute: ({ document, transaction }, args)=>{
            const entity = requiredEntity(document, args.id), boundaries = requiredBoundaries(document, args.boundaryIds, entity.id);
            const updated = transaction.updateObject(entity.id, {
                payload: extendEntityPayload(entity, boundaries, args.pickPoint)
            });
            refreshAssociativeDimensions(transaction, [
                entity.id
            ]);
            return updated;
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'LENGTHEN',
        aliases: [
            'LEN'
        ],
        title: 'Lengthen entity',
        execute: ({ document, transaction }, args)=>{
            const entity = requiredEntity(document, args.id);
            const updated = transaction.updateObject(entity.id, {
                payload: lengthenEntityPayload(entity, args)
            });
            refreshAssociativeDimensions(transaction, [
                entity.id
            ]);
            return updated;
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'STRETCH',
        aliases: [
            'S'
        ],
        title: 'Stretch vertices',
        execute: ({ document, transaction }, args)=>{
            const ids = entityIds(args);
            if (ids.length > 4096) throw new KJValidationError('STRETCH supports at most 4096 entities per operation');
            const updates = ids.map((id)=>{
                const entity = requiredEntity(document, id);
                return {
                    entity,
                    payload: stretchEntityPayload(entity, args)
                };
            }).filter((value)=>value.payload != null);
            if (!updates.length) throw new KJValidationError('STRETCH crossing window contains no editable vertices');
            const changed = updates.map((value)=>transaction.updateObject(value.entity.id, {
                    payload: value.payload
                }));
            refreshAssociativeDimensions(transaction, changed.map((entity)=>entity.id));
            return changed;
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'PEDIT',
        aliases: [
            'PE',
            'POLYLINEEDIT'
        ],
        title: 'Edit polyline topology',
        execute: ({ document, transaction }, args)=>{
            const entity = requiredEntity(document, args.id);
            const location = resolvePolylineEditLocation(entity, args);
            const payload = editPolylinePayload(entity, args);
            const operation = normalizeName(args.operation);
            const updated = transaction.updateObject(entity.id, {
                payload
            });
            if (operation === 'INSERT') migratePolylineDimensionAssociations(transaction, entity.id, {
                operation,
                vertexIndex: location.segmentIndex + 1
            });
            if (operation === 'DELETE') migratePolylineDimensionAssociations(transaction, entity.id, {
                operation,
                vertexIndex: location.vertexIndex
            });
            if (operation === 'REVERSE') migratePolylineDimensionAssociations(transaction, entity.id, {
                operation,
                vertexCount: payload.vertices.length
            });
            refreshAssociativeDimensions(transaction, [
                entity.id
            ]);
            return updated;
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'CHAMFER',
        aliases: [
            'CHA'
        ],
        title: 'Chamfer lines',
        execute: (context, args)=>editLinePair(context, args, chamferLinePair)
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'FILLET',
        aliases: [
            'F'
        ],
        title: 'Fillet lines',
        execute: (context, args)=>editLinePair(context, args, filletLinePair)
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'GRIPEDIT',
        title: 'Edit entity grip',
        execute: ({ document, transaction }, args)=>{
            const entity = requiredEntity(document, args.id);
            const payload = editEntityGrip(entity, args.gripId, args.point);
            if (entity.type === 'LEADER' && args.gripId === 'text' && entity.payload.annotationId) {
                const annotation = requiredEntity(document, entity.payload.annotationId);
                if (annotation.type !== 'MTEXT') throw new KJValidationError('LEADER annotation must reference MTEXT for native editing');
                transaction.updateObject(annotation.id, {
                    payload: {
                        position: payload.textPosition
                    }
                });
            }
            const updated = transaction.updateObject(entity.id, {
                payload
            });
            refreshAssociativeDimensions(transaction, [
                entity.id
            ]);
            return updated;
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'LENGTH',
        aliases: [
            'LISTLENGTH'
        ],
        title: 'Measure entity length',
        transactional: false,
        execute: ({ document }, args)=>entityIds(args).map((id)=>({
                    id,
                    ...entityLength2(requiredEntity(document, id))
                }))
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'AREA',
        title: 'Measure entity area',
        transactional: false,
        execute: ({ document }, args)=>entityIds(args).map((id)=>({
                    id,
                    ...entityArea2(requiredEntity(document, id))
                }))
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'NEAREST',
        title: 'Nearest point on entity',
        transactional: false,
        execute: ({ document }, args)=>({
                id: String(args.id),
                ...nearestPointOnEntity2(requiredEntity(document, args.id), args.point)
            })
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'INTERSECT',
        aliases: [
            'INTERSECTION'
        ],
        title: 'Intersect entities',
        transactional: false,
        execute: ({ document }, args)=>({
                firstId: String(args.firstId),
                secondId: String(args.secondId),
                ...intersectEntityPair2(requiredEntity(document, args.firstId), requiredEntity(document, args.secondId))
            })
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'DISTANCE',
        aliases: [
            'DI',
            'DIST'
        ],
        title: 'Measure distance',
        transactional: false,
        execute: ({ document }, args)=>{
            const point = vec2(args.point ?? args.firstPoint, 'point');
            if (args.id != null) return {
                mode: 'point-entity',
                id: String(args.id),
                ...nearestPointOnEntity2(requiredEntity(document, args.id), point)
            };
            const second = vec2(args.secondPoint, 'secondPoint');
            return {
                mode: 'point-point',
                firstPoint: point,
                secondPoint: second,
                distance: distance2(point, second)
            };
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    disposers.push(registry.register({
        id: 'ANGLE',
        aliases: [
            'ANG'
        ],
        title: 'Measure angle',
        transactional: false,
        execute: (_context, args)=>{
            const first = args.vertex == null ? vec2(args.firstVector, 'firstVector') : subtract2(vec2(args.firstPoint, 'firstPoint'), vec2(args.vertex, 'vertex'));
            const second = args.vertex == null ? vec2(args.secondVector, 'secondVector') : subtract2(vec2(args.secondPoint, 'secondPoint'), vec2(args.vertex, 'vertex'));
            const firstLength = Math.hypot(...first), secondLength = Math.hypot(...second);
            if (firstLength <= 1e-15 || secondLength <= 1e-15) throw new KJValidationError('Angle vectors must be non-zero');
            const radians = Math.acos(Math.max(-1, Math.min(1, dot2(first, second) / (firstLength * secondLength))));
            return {
                radians,
                degrees: radians * 180 / Math.PI
            };
        }
    }, {
        owner: '@kanjieteam/kjdraw'
    }));
    return ()=>disposers.reverse().forEach((dispose)=>dispose());
}
function entityIds(args = {}) {
    const ids = args.ids ?? (args.id == null ? [] : [
        args.id
    ]);
    if (!Array.isArray(ids) || !ids.length) throw new KJValidationError('Command requires at least one entity id');
    return [
        ...new Set(ids.map(String))
    ];
}
function solidAuthority(sdk) {
    const authority = sdk?.solidAuthority;
    if (!authority || authority.authoritative !== true || typeof authority.openMesh !== 'function') throw new KJValidationError('KJCore Rust 三维权威内核未就绪');
    return authority;
}
function solidPayload(session, extra = {}) {
    const value = session.serialize();
    if (value?.validation?.valid !== true) throw new KJValidationError('KJCore returned an invalid solid');
    return {
        ...value,
        ...clone(extra),
        kernelAuthority: 'kjcore-rust-wasm',
        solidModelVersion: 1
    };
}
function createAuthoritativeSolid({ sdk, transaction }, args, method) {
    const authority = solidAuthority(sdk), factory = authority[method];
    if (typeof factory !== 'function') throw new KJValidationError(`KJCore solid operation is unavailable: ${method}`);
    const session = factory(args);
    try {
        return transaction.createEntity('SOLID3D', solidPayload(session, args.layerId == null ? {} : {
            layerId: args.layerId
        }), args.ownerId === undefined ? {} : {
            ownerId: args.ownerId
        });
    } finally{
        session.close();
    }
}
function requiredSolidEntity(document, id) {
    const entity = requiredEntity(document, id);
    if (entity.type !== 'SOLID3D') throw new KJValidationError(`Entity is not an authoritative SOLID3D: ${String(id)}`);
    return entity;
}
function openSolid(sdk, entity) {
    return solidAuthority(sdk).openMesh({
        vertices: entity.payload.vertices,
        triangles: entity.payload.triangles
    });
}
function vec3(value, label) {
    if (!Array.isArray(value) || value.length < 2) throw new KJValidationError(`${label} must be a 2D or 3D point`);
    const result = [
        Number(value[0]),
        Number(value[1]),
        Number(value[2] ?? 0)
    ];
    if (!result.every(Number.isFinite)) throw new KJValidationError(`${label} must contain finite coordinates`);
    return result;
}
function normalizeXrefScale(value = 1) {
    const result = Array.isArray(value) ? vec3(value.length === 2 ? [
        ...value,
        1
    ] : value, 'scale') : [
        Number(value),
        Number(value),
        Number(value)
    ];
    if (!result.every((component)=>Number.isFinite(component) && component !== 0)) throw new KJValidationError('External reference scale must be finite and non-zero');
    return result;
}
function normalizeExternalReferenceSource(value = {}) {
    const source = typeof value === 'string' ? {
        kind: 'local-file',
        path: value
    } : clone(value);
    const kind = String(source?.kind ?? (source?.assetPath ? 'project-asset' : 'local-file')).toLowerCase();
    const path = String(source?.path ?? source?.assetPath ?? '').replace(/\\/g, '/').trim();
    if (!path) throw new KJValidationError('External reference local path or project asset path is required');
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(path)) throw new KJValidationError('External references cannot use remote URLs');
    if (kind === 'project-asset') {
        const parts = path.split('/');
        if (!path.startsWith('assets/xrefs/') || parts.some((part)=>!part || part === '.' || part === '..')) throw new KJValidationError('Project external references must use a safe assets/xrefs/ path');
    } else if (kind !== 'local-file') throw new KJValidationError(`Unsupported external reference source: ${kind}`);
    return {
        kind,
        path
    };
}
function normalizePlotSettings(value = {}) {
    const device = String(value.device ?? 'pdf').toLowerCase();
    if (![
        'pdf',
        'printer',
        'png'
    ].includes(device)) throw new KJValidationError(`Unsupported plot device: ${device}`);
    const area = String(value.area ?? 'layout').toLowerCase();
    if (![
        'layout',
        'display',
        'extents',
        'window'
    ].includes(area)) throw new KJValidationError(`Unsupported plot area: ${area}`);
    const rotation = Number(value.rotation ?? 0);
    if (![
        0,
        90,
        180,
        270
    ].includes(rotation)) throw new KJValidationError('Plot rotation must be 0, 90, 180 or 270 degrees');
    const scale = value.scale === 'fit' || value.fit === true ? {
        mode: 'fit'
    } : {
        mode: 'custom',
        numerator: Number(value.numerator ?? 1),
        denominator: Number(value.denominator ?? 1)
    };
    if (scale.mode === 'custom' && ![
        scale.numerator,
        scale.denominator
    ].every((number)=>Number.isFinite(number) && number > 0)) throw new KJValidationError('Custom plot scale must use positive finite values');
    const window = area === 'window' ? [
        vec3(value.window?.[0], 'plot window start'),
        vec3(value.window?.[1], 'plot window end')
    ] : null;
    return {
        device,
        media: String(value.media ?? 'ISO_A4'),
        area,
        window,
        scale,
        centered: value.centered !== false,
        rotation,
        plotStyleId: value.plotStyleId == null ? null : String(value.plotStyleId),
        lineweights: value.lineweights !== false,
        outputQualityDpi: Number(value.outputQualityDpi ?? 600)
    };
}
const MAX_BATCH_BLOCK_RECORDS = 256;
const MAX_BATCH_BLOCK_MEMBERS_PER_DEFINITION = 1024;
const MAX_BATCH_BLOCK_MEMBERS_TOTAL = 2048;
const BATCH_LINEWEIGHTS = new Set([
    -3,
    -2,
    -1,
    0,
    5,
    9,
    13,
    15,
    18,
    20,
    25,
    30,
    35,
    40,
    50,
    53,
    60,
    70,
    80,
    90,
    100,
    106,
    120,
    140,
    158,
    200,
    211
]);
function validateCommandData(input, label = 'CREATEBATCH resources') {
    let nodes = 0;
    const visit = (value, depth)=>{
        if (++nodes > 1000000 || depth > 32) throw new KJValidationError(`${label} exceeds the data traversal budget`);
        if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
        if (typeof value === 'number' && Number.isFinite(value)) return;
        if (!value || typeof value !== 'object') throw new KJValidationError(`${label} requires finite JSON data`);
        const array = Array.isArray(value);
        if (array ? Object.getPrototypeOf(value) !== Array.prototype : ![
            Object.prototype,
            null
        ].includes(Object.getPrototypeOf(value))) throw new KJValidationError(`${label} requires plain data objects and arrays`);
        for (const key of Reflect.ownKeys(value)){
            if (array && key === 'length') continue;
            const descriptor = Object.getOwnPropertyDescriptor(value, key);
            if (typeof key !== 'string' || [
                '__proto__',
                'constructor',
                'prototype'
            ].includes(key) || !('value' in descriptor) || !descriptor.enumerable) throw new KJValidationError(`${label} rejects accessors and hidden or unsafe fields`);
            if (array && (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= value.length)) throw new KJValidationError(`${label} arrays reject custom properties`);
            visit(descriptor.value, depth + 1);
        }
        if (array) {
            for(let index = 0; index < value.length; index++)if (!Object.hasOwn(value, index)) throw new KJValidationError(`${label} arrays must be dense`);
        }
    };
    visit(input, 0);
}
function compoundRootIds(document, ids) {
    const selected = new Set(ids);
    for (const id of [
        ...selected
    ]){
        const object = document.getObject(id, {
            includeErased: true
        });
        if (object?.type === 'LEADER' && object.payload.ownsAnnotation === true && object.payload.annotationId) selected.add(String(object.payload.annotationId));
        for (const leader of document.listObjects({
            includeErased: true
        }))if (leader.type === 'LEADER' && leader.payload.ownsAnnotation === true && leader.payload.annotationId === id) selected.add(leader.id);
    }
    return [
        ...selected
    ].filter((id)=>{
        const object = document.getObject(id, {
            includeErased: true
        });
        const parent = object?.payload.parentInsertId ?? (object?.type === 'SEQEND' ? object.ownerId : null);
        return !parent || !selected.has(parent);
    });
}
function effectiveEntityLayerId(document, entity) {
    return String(entity.payload.layerId ?? document.getTable('layers')?.currentId ?? '');
}
function assertOwnedLeaderPairWritable(document, entity, command) {
    const layerId = effectiveEntityLayerId(document, entity);
    const layer = document.getObject(layerId);
    const protectedRecord = entity.payload.locked === true ? {
        reason: 'locked'
    } : entity.payload.frozen === true ? {
        reason: 'frozen'
    } : entity.payload.visible === false ? {
        reason: 'hidden'
    } : layer?.payload.locked === true ? {
        reason: 'locked'
    } : layer?.payload.frozen === true ? {
        reason: 'frozen'
    } : layer?.payload.visible === false ? {
        reason: 'hidden'
    } : null;
    if (!protectedRecord) return;
    throw new KJValidationError(`${command}: owned LEADER annotation pair contains ${protectedRecord.reason} geometry`, {
        policy: 'layer-editability',
        commandId: command,
        layerId,
        entityId: entity.id,
        reason: protectedRecord.reason
    });
}
function leaderAnnotationPositionMatches(leader, annotation) {
    const first = leader.payload.textPosition, second = annotation.payload.position;
    if (!Array.isArray(first) || !Array.isArray(second) || first.length < 2 || second.length < 2) return false;
    const values = [
        Number(first[0]),
        Number(first[1]),
        Number(first[2] ?? 0),
        Number(second[0]),
        Number(second[1]),
        Number(second[2] ?? 0)
    ];
    return values.every(Number.isFinite) && Math.hypot(values[0] - values[3], values[1] - values[4], values[2] - values[5]) <= 1e-9;
}
function resolveOwnedLeaderPairSelection(document, inputIds, command) {
    const ids = new Set(inputIds);
    const pairs = new Map();
    const leaders = document.listEntities({
        type: 'LEADER'
    });
    const inspect = (member)=>{
        let candidates = [];
        if (member.type === 'LEADER') {
            if (member.payload.annotationId == null && member.payload.ownsAnnotation !== true && !member.payload.unresolvedLeaderAnnotation) return;
            candidates = [
                member
            ];
        } else if (member.type === 'MTEXT') {
            candidates = leaders.filter((leader)=>String(leader.payload.annotationId ?? '') === member.id);
            if (!candidates.length) return;
        } else return;
        if (candidates.length !== 1) throw new KJValidationError(`${command} rejects ambiguous LEADER annotation ownership`);
        const leader = candidates[0];
        if (leader.payload.ownsAnnotation !== true || leader.payload.annotationType !== 0 || leader.payload.unresolvedLeaderAnnotation || !leader.payload.annotationId) {
            throw new KJValidationError(`${command} requires an owning, resolved LEADER + MTEXT annotation pair`);
        }
        const annotation = document.getObject(String(leader.payload.annotationId));
        if (!annotation || annotation.kind !== 'entity' || annotation.type !== 'MTEXT') throw new KJValidationError(`${command} rejects a broken LEADER annotation reference`);
        const reverse = leaders.filter((candidate)=>String(candidate.payload.annotationId ?? '') === annotation.id);
        if (reverse.length !== 1 || reverse[0].id !== leader.id) throw new KJValidationError(`${command} rejects ambiguous LEADER annotation ownership`);
        if (leader.ownerId !== annotation.ownerId) throw new KJValidationError(`${command} rejects a LEADER annotation pair across drawing spaces`);
        if (effectiveEntityLayerId(document, leader) !== effectiveEntityLayerId(document, annotation)) throw new KJValidationError(`${command} rejects a LEADER annotation pair across layers`);
        if (!leaderAnnotationPositionMatches(leader, annotation)) throw new KJValidationError(`${command} rejects a LEADER annotation pair with drifted text positions`);
        assertOwnedLeaderPairWritable(document, leader, command);
        assertOwnedLeaderPairWritable(document, annotation, command);
        ids.add(leader.id);
        ids.add(annotation.id);
        pairs.set(leader.id, {
            leaderId: leader.id,
            annotationId: annotation.id
        });
    };
    for (const id of [
        ...ids
    ]){
        const member = document.getObject(id);
        if (member?.kind === 'entity') inspect(member);
    }
    const pairIds = new Set([
        ...pairs.values()
    ].flatMap((pair)=>[
            pair.leaderId,
            pair.annotationId
        ]));
    return {
        ids: [
            ...ids
        ],
        pairIds,
        pairs: [
            ...pairs.values()
        ]
    };
}
function eraseEntities({ document, transaction }, args) {
    const state = document.snapshot();
    const impact = createEraseImpact(document, {
        expectedRevision: document.revision,
        units: state.header.units,
        operation: 'erase',
        ids: entityIds(args),
        tolerance: 1e-9,
        maxBytes: 1024
    }, {
        maxIds: 4096,
        maxObjectsLimit: Math.max(1, Object.keys(state.objects).length),
        allowCompoundRecords: true,
        analyzeConnectivity: false,
        mode: 'decision'
    });
    if (!impact.canErase) {
        const blocker = impact.blockers[0];
        if (blocker.kind === 'protected-entity') throw new KJValidationError(blocker.message, {
            policy: 'layer-editability',
            commandId: 'ERASE',
            entityId: blocker.sourceId,
            reason: blocker.reason
        });
        throw new KJValidationError(blocker.message);
    }
    const erased = impact.eraseRootIds.map((id)=>transaction.eraseObject(id)).filter((object)=>object !== null);
    replaceEntityMemberships(transaction, impact.effectiveEraseIds, []);
    return erased;
}
function structuralRecord(value, allowed, required, label) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || ![
        Object.prototype,
        null
    ].includes(Object.getPrototypeOf(value))) throw new KJValidationError(`${label} must be a plain object`);
    const descriptors = Object.getOwnPropertyDescriptors(value);
    if (Reflect.ownKeys(value).some((key)=>typeof key !== 'string' || !allowed.includes(key) || !descriptors[key]?.enumerable || !Object.hasOwn(descriptors[key], 'value')) || required.some((key)=>!Object.hasOwn(value, key))) throw new KJValidationError(`${label} fields do not match the declared data format`);
    return value;
}
function structuralId(value, label) {
    if (typeof value !== 'string' || !value.trim() || value !== value.trim() || value.length > 256 || /[\u0000-\u001f\u007f]/.test(value) || [
        '__proto__',
        'constructor',
        'prototype'
    ].includes(value)) throw new KJValidationError(`${label} must be a bounded nonempty exact object ID`);
    return value;
}
function structuralIds(value, label) {
    if (!Array.isArray(value) || !value.length || value.length > 64) throw new KJValidationError(`${label} must contain 1 to 64 exact object IDs`);
    const ids = value.map((id, index)=>structuralId(id, `${label}[${index}]`));
    if (new Set(ids).size !== ids.length) throw new KJValidationError(`${label} must not contain duplicate object IDs`);
    return ids;
}
function structuralLayer(document, value, label) {
    const id = structuralId(value, label), layer = document.getObject(id);
    if (!layer || layer.kind !== 'table-record' || layer.type !== 'LAYER') throw new KJValidationError(`${label} does not identify a live layer record: ${id}`);
    const reason = layer.payload.locked === true ? 'locked' : layer.payload.frozen === true ? 'frozen' : layer.payload.visible === false ? 'hidden' : null;
    if (reason) throw new KJValidationError(`STRUCTURALEDIT: layer "${layer.name ?? id}" is ${reason}; unlock, thaw or show it before editing`, {
        policy: 'layer-editability',
        commandId: 'STRUCTURALEDIT',
        layerId: id,
        layerName: layer.name,
        entityId: null,
        reason
    });
    return layer;
}
function structuralEntity(document, id) {
    const entity = document.getObject(id);
    if (!entity || entity.kind !== 'entity') throw new KJValidationError(`STRUCTURALEDIT relayer entity does not exist: ${id}`);
    if (entity.ownerId !== document.spaces.modelSpaceId) throw new KJValidationError(`STRUCTURALEDIT relayer entity must be in model space: ${id}`);
    const layer = structuralLayer(document, effectiveEntityLayerId(document, entity), `STRUCTURALEDIT source layer for ${id}`);
    const reason = entity.payload.locked === true ? 'locked' : entity.payload.frozen === true ? 'frozen' : entity.payload.visible === false ? 'hidden' : null;
    if (reason) throw new KJValidationError(`STRUCTURALEDIT: entity ${id} is ${reason}; unlock, thaw or show it before editing`, {
        policy: 'layer-editability',
        commandId: 'STRUCTURALEDIT',
        layerId: layer.id,
        layerName: layer.name,
        entityId: id,
        reason
    });
    return entity;
}
function structuralPoint(value, label) {
    if (!Array.isArray(value) || value.length !== 3 || value.some((coordinate)=>typeof coordinate !== 'number' || !Number.isFinite(coordinate) || Math.abs(coordinate) > 1e12) || value[2] !== 0) throw new KJValidationError(`${label} must be an exact finite [x,y,0] point within ±1e12`);
    return [
        value[0],
        value[1],
        0
    ];
}
function requireStructuralEraseScope(document, ids, includedIds) {
    for (const id of ids){
        const record = document.getObject(id);
        if (!record) throw new KJValidationError(`STRUCTURALEDIT erase entity does not exist: ${id}`);
        if (record.kind === 'entity' && record.ownerId === document.spaces.modelSpaceId) continue;
        if (record.type === 'SEQEND' && typeof record.ownerId === 'string' && includedIds.has(record.ownerId)) {
            const insert = document.getObject(record.ownerId);
            if (insert?.kind === 'entity' && insert.type === 'INSERT' && insert.ownerId === document.spaces.modelSpaceId) continue;
        }
        throw new KJValidationError(`STRUCTURALEDIT erase is limited to model-space entities and their owned INSERT sequence records: ${id}`);
    }
}
function validateStructuralCreationData(value) {
    let count = 0;
    const seen = new Set();
    const visit = (item, depth)=>{
        if (++count > 32768 || depth > 16) throw new KJValidationError('STRUCTURALEDIT creation data exceeds its bounded working set');
        if (item === null || typeof item === 'boolean') return;
        if (typeof item === 'number' && Number.isFinite(item) && Math.abs(item) <= 1e12) return;
        if (typeof item === 'string' && item.length <= 4096) return;
        if (!item || typeof item !== 'object' || seen.has(item) || (Array.isArray(item) ? Object.getPrototypeOf(item) !== Array.prototype : ![
            Object.prototype,
            null
        ].includes(Object.getPrototypeOf(item)))) throw new KJValidationError('STRUCTURALEDIT creations require acyclic finite plain data');
        seen.add(item);
        const descriptors = Object.getOwnPropertyDescriptors(item);
        if (Array.isArray(item) && (item.length > 4096 || Object.keys(item).length !== item.length)) throw new KJValidationError('STRUCTURALEDIT creation arrays must be dense and bounded');
        for (const key of Reflect.ownKeys(item)){
            if (Array.isArray(item) && key === 'length') continue;
            const descriptor = typeof key === 'string' ? descriptors[key] : undefined;
            if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value') || Array.isArray(item) && !/^(0|[1-9]\d*)$/.test(String(key))) throw new KJValidationError('STRUCTURALEDIT creations reject accessors, symbols and opaque fields');
            visit(descriptor.value, depth + 1);
        }
        seen.delete(item);
    };
    visit(value, 0);
    if (new TextEncoder().encode(JSON.stringify(value)).length > 1048576) throw new KJValidationError('STRUCTURALEDIT creations exceed 1 MiB');
}
function structuralVertices(value, closed, maximum, label) {
    if (!Array.isArray(value) || value.length < (closed ? 3 : 2) || value.length > maximum) throw new KJValidationError(`${label} requires ${closed ? '3' : '2'} to ${maximum} vertices`);
    const points = value.map((point, index)=>structuralPoint(point, `${label}[${index}]`));
    if (points.some((point, index)=>index > 0 && Math.hypot(point[0] - points[index - 1][0], point[1] - points[index - 1][1]) <= 1e-12) || closed && Math.hypot(points[0][0] - points.at(-1)[0], points[0][1] - points.at(-1)[1]) <= 1e-12) throw new KJValidationError(`${label} must not repeat vertices at a segment or implicit closure`);
    return points;
}
function structuralSegmentsMeet(a, b, c, d) {
    const cross = (p, q, r)=>(q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    const on = (p, q, r)=>Math.abs(cross(p, q, r)) <= 1e-12 && r[0] >= Math.min(p[0], q[0]) - 1e-12 && r[0] <= Math.max(p[0], q[0]) + 1e-12 && r[1] >= Math.min(p[1], q[1]) - 1e-12 && r[1] <= Math.max(p[1], q[1]) + 1e-12;
    const ac = cross(a, b, c), ad = cross(a, b, d), ca = cross(c, d, a), cb = cross(c, d, b);
    return (ac > 1e-12 && ad < -1e-12 || ac < -1e-12 && ad > 1e-12) && (ca > 1e-12 && cb < -1e-12 || ca < -1e-12 && cb > 1e-12) || on(a, b, c) || on(a, b, d) || on(c, d, a) || on(c, d, b);
}
function structuralInside(point, polygon) {
    let inside = false;
    for(let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++){
        const a = polygon[index], b = polygon[previous];
        if (a[1] > point[1] !== b[1] > point[1] && point[0] < (b[0] - a[0]) * (point[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    return inside;
}
function structuralHatchLoops(value) {
    if (!Array.isArray(value) || !value.length || value.length > 32) throw new KJValidationError('STRUCTURALEDIT HATCH requires 1 to 32 polygon loops');
    const loops = value.map((raw, index)=>{
        const loop = structuralRecord(raw, [
            'external',
            'closed',
            'vertices'
        ], [
            'external',
            'closed',
            'vertices'
        ], 'STRUCTURALEDIT HATCH loop');
        if (loop.external !== (index === 0) || loop.closed !== true) throw new KJValidationError('STRUCTURALEDIT HATCH first loop must be outer and later closed loops empty islands');
        const vertices = structuralVertices(loop.vertices, true, 256, 'STRUCTURALEDIT HATCH vertices'), origin = vertices[0];
        const twiceArea = vertices.reduce((sum, a, vertex)=>{
            const b = vertices[(vertex + 1) % vertices.length];
            return sum + (a[0] - origin[0]) * (b[1] - origin[1]) - (b[0] - origin[0]) * (a[1] - origin[1]);
        }, 0);
        if (Math.abs(twiceArea) <= 1e-12) throw new KJValidationError('STRUCTURALEDIT HATCH loops must have nonzero area');
        for(let a = 0; a < vertices.length; a++)for(let b = a + 1; b < vertices.length; b++){
            if (b === a + 1 || a === 0 && b === vertices.length - 1) continue;
            if (structuralSegmentsMeet(vertices[a], vertices[(a + 1) % vertices.length], vertices[b], vertices[(b + 1) % vertices.length])) throw new KJValidationError('STRUCTURALEDIT HATCH loops must be simple polygons');
        }
        return {
            external: index === 0,
            closed: true,
            vertices
        };
    });
    if (loops.reduce((sum, loop)=>sum + loop.vertices.length, 0) > 4096) throw new KJValidationError('STRUCTURALEDIT HATCH boundary exceeds 4096 vertices');
    for(let a = 0; a < loops.length; a++)for(let b = a + 1; b < loops.length; b++){
        const first = loops[a].vertices, second = loops[b].vertices;
        for(let i = 0; i < first.length; i++)for(let j = 0; j < second.length; j++)if (structuralSegmentsMeet(first[i], first[(i + 1) % first.length], second[j], second[(j + 1) % second.length])) throw new KJValidationError('STRUCTURALEDIT HATCH loops must not intersect or touch');
        if (a === 0 ? !structuralInside(second[0], first) : structuralInside(second[0], first) || structuralInside(first[0], second)) throw new KJValidationError('STRUCTURALEDIT HATCH islands must be strictly inside the outer loop and disjoint');
    }
    return loops;
}
export function prepareStructuralEdit(document, args) {
    const input = structuralRecord(args, [
        'eraseIds',
        'reconnections',
        'relayer',
        'creations'
    ], [
        'eraseIds',
        'reconnections'
    ], 'STRUCTURALEDIT');
    const eraseIds = structuralIds(input.eraseIds, 'STRUCTURALEDIT eraseIds'), state = document.snapshot();
    requireStructuralEraseScope(document, eraseIds, new Set(eraseIds));
    const impact = createEraseImpact(document, {
        expectedRevision: document.revision,
        units: state.header.units,
        operation: 'erase',
        ids: eraseIds,
        tolerance: 1e-9,
        maxBytes: 1024
    }, {
        maxIds: 64,
        maxObjectsLimit: Math.max(1, Object.keys(state.objects).length),
        allowCompoundRecords: true,
        analyzeConnectivity: false,
        mode: 'decision'
    });
    if (!impact.canErase) {
        const blocker = impact.blockers[0];
        if (blocker.kind === 'protected-entity') throw new KJValidationError(blocker.message, {
            policy: 'layer-editability',
            commandId: 'STRUCTURALEDIT',
            entityId: blocker.sourceId,
            reason: blocker.reason
        });
        throw new KJValidationError(blocker.message);
    }
    requireStructuralEraseScope(document, impact.effectiveEraseIds, new Set(impact.effectiveEraseIds));
    if (!Array.isArray(input.reconnections) || input.reconnections.length > 16) throw new KJValidationError('STRUCTURALEDIT reconnections must contain 0 to 16 exact entities');
    const reconnectionIds = new Set(), reconnections = input.reconnections.map((value, index)=>{
        const item = structuralRecord(value, [
            'id',
            'type',
            'points',
            'layerId'
        ], [
            'id',
            'type',
            'points',
            'layerId'
        ], `STRUCTURALEDIT reconnections[${index}]`);
        const id = structuralId(item.id, `STRUCTURALEDIT reconnections[${index}].id`);
        if (reconnectionIds.has(id)) throw new KJValidationError('STRUCTURALEDIT reconnection IDs must be unique');
        reconnectionIds.add(id);
        if (Object.hasOwn(state.objects, id)) throw new KJValidationError(`STRUCTURALEDIT reconnection ID already exists: ${id}`);
        const type = String(item.type);
        if (type !== 'LINE' && type !== 'LWPOLYLINE') throw new KJValidationError('STRUCTURALEDIT reconnects only exact LINE or LWPOLYLINE geometry');
        if (!Array.isArray(item.points) || item.points.length < 2 || item.points.length > 64 || type === 'LINE' && item.points.length !== 2) throw new KJValidationError(`STRUCTURALEDIT ${type} requires ${type === 'LINE' ? 'exactly 2' : '2 to 64'} points`);
        const points = item.points.map((point, pointIndex)=>structuralPoint(point, `STRUCTURALEDIT reconnections[${index}].points[${pointIndex}]`));
        if (points.some((point, pointIndex)=>pointIndex > 0 && Math.hypot(point[0] - points[pointIndex - 1][0], point[1] - points[pointIndex - 1][1]) <= 1e-12)) throw new KJValidationError(`STRUCTURALEDIT reconnection ${id} has duplicate consecutive points`);
        const layer = structuralLayer(document, item.layerId, `STRUCTURALEDIT reconnection layer for ${id}`);
        return {
            id,
            type,
            points,
            layerId: layer.id
        };
    });
    const creations = [];
    if (input.creations !== undefined) {
        validateStructuralCreationData(input.creations);
        if (!Array.isArray(input.creations) || !input.creations.length || input.creations.length + reconnections.length > 16) throw new KJValidationError('STRUCTURALEDIT supports at most 16 total creations and reconnections; creations must be nonempty');
        for (const raw of input.creations){
            const item = structuralRecord(raw, [
                'id',
                'type',
                'payload'
            ], [
                'id',
                'type',
                'payload'
            ], 'STRUCTURALEDIT creation'), id = structuralId(item.id, 'STRUCTURALEDIT creation ID');
            if (reconnectionIds.has(id) || Object.hasOwn(state.objects, id)) throw new KJValidationError(`STRUCTURALEDIT creation ID must be unique and new: ${id}`);
            reconnectionIds.add(id);
            const type = item.type;
            const patternFields = [
                'patternName',
                'solid',
                'patternLines',
                'patternDefinitionAngle',
                'patternDefinitionScale',
                'patternScale',
                'patternAngle'
            ];
            const fields = type === 'LINE' ? [
                'start',
                'end',
                'layerId'
            ] : type === 'LWPOLYLINE' ? [
                'vertices',
                'closed',
                'layerId'
            ] : type === 'HATCH' ? [
                'boundaryLoops',
                ...patternFields,
                'layerId'
            ] : type === 'TEXT' ? [
                'text',
                'position',
                'height',
                'rotation',
                'layerId'
            ] : null;
            if (!fields) throw new KJValidationError('STRUCTURALEDIT creations support only native LINE, LWPOLYLINE, HATCH and TEXT');
            const payload = structuralRecord(item.payload, fields, fields, 'STRUCTURALEDIT creation payload');
            const layer = structuralLayer(document, payload.layerId, `STRUCTURALEDIT creation layer for ${id}`);
            if (!document.getTable('layers')?.records.some((record)=>record.id === layer.id)) throw new KJValidationError('STRUCTURALEDIT creation layer must belong to the live layer table');
            let geometry;
            if (type === 'LINE') {
                const points = structuralVertices([
                    payload.start,
                    payload.end
                ], false, 2, 'STRUCTURALEDIT LINE');
                geometry = {
                    start: points[0],
                    end: points[1]
                };
            } else if (type === 'LWPOLYLINE') {
                if (typeof payload.closed !== 'boolean') throw new KJValidationError('STRUCTURALEDIT LWPOLYLINE closed must be explicit');
                geometry = {
                    vertices: structuralVertices(payload.vertices, payload.closed, 64, 'STRUCTURALEDIT LWPOLYLINE'),
                    closed: payload.closed
                };
            } else if (type === 'HATCH') {
                const supplied = Object.fromEntries(patternFields.map((key)=>[
                        key,
                        payload[key]
                    ])), pattern = nativeHatchPattern(supplied);
                if (!Array.isArray(payload.patternLines) || payload.solid !== true && !payload.patternLines.length || stableHash(pattern) !== stableHash(supplied)) throw new KJValidationError('STRUCTURALEDIT HATCH requires a complete canonical native PAT definition');
                geometry = {
                    boundaryLoops: structuralHatchLoops(payload.boundaryLoops),
                    ...pattern
                };
            } else {
                if (typeof payload.text !== 'string' || !payload.text.trim() || payload.text.length > 4096 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(payload.text) || typeof payload.height !== 'number' || payload.height <= 1e-12 || typeof payload.rotation !== 'number') throw new KJValidationError('STRUCTURALEDIT TEXT requires explicit bounded text, height and rotation');
                geometry = {
                    text: payload.text,
                    position: structuralPoint(payload.position, 'STRUCTURALEDIT TEXT position'),
                    height: payload.height,
                    rotation: payload.rotation
                };
                if (layoutCadText(geometry).corners.some((point)=>point.some((coordinate)=>!Number.isFinite(coordinate) || Math.abs(coordinate) > 1e12))) throw new KJValidationError('STRUCTURALEDIT TEXT exceeds the finite ±1e12 display budget');
            }
            creations.push({
                id,
                type: type,
                payload: {
                    ...geometry,
                    layerId: layer.id
                }
            });
        }
        if (creations.reduce((sum, spec)=>sum + (spec.type === 'HATCH' ? spec.payload.boundaryLoops.reduce((count, loop)=>count + loop.vertices.length, 0) : 0), 0) > 4096) throw new KJValidationError('STRUCTURALEDIT creation batch exceeds 4096 hatch vertices');
    }
    let relayer = null;
    if (input.relayer !== undefined) {
        const relayerInput = structuralRecord(input.relayer, [
            'ids',
            'layerId'
        ], [
            'ids',
            'layerId'
        ], 'STRUCTURALEDIT relayer');
        const requestedIds = structuralIds(relayerInput.ids, 'STRUCTURALEDIT relayer.ids');
        const resolved = resolveOwnedLeaderPairSelection(document, requestedIds, 'STRUCTURALEDIT');
        if (resolved.ids.length !== requestedIds.length || resolved.ids.some((id)=>!requestedIds.includes(id))) throw new KJValidationError('STRUCTURALEDIT relayer must explicitly include both members of every owned LEADER + MTEXT pair');
        const erased = new Set(impact.effectiveEraseIds);
        if (requestedIds.some((id)=>erased.has(id))) throw new KJValidationError('STRUCTURALEDIT eraseIds and relayer.ids must not overlap, including owned or attached erase records');
        const targetLayer = structuralLayer(document, relayerInput.layerId, 'STRUCTURALEDIT target layer');
        for (const id of requestedIds){
            const entity = structuralEntity(document, id);
            if (effectiveEntityLayerId(document, entity) === targetLayer.id) throw new KJValidationError(`STRUCTURALEDIT relayer contains an unchanged entity: ${id}`);
        }
        relayer = {
            ids: requestedIds,
            layerId: targetLayer.id
        };
    }
    const changedIds = new Set([
        ...impact.effectiveEraseIds,
        ...relayer?.ids ?? [],
        ...reconnectionIds
    ]);
    if (creations.length) {
        const erasedIds = new Set(impact.effectiveEraseIds);
        for (const record of Object.values(state.objects))if (!record.erased && record.kind === 'group' && [
            'GROUP',
            'SELECTION_SET'
        ].includes(record.type) && Array.isArray(record.payload.memberIds) && record.payload.memberIds.some((id)=>typeof id === 'string' && erasedIds.has(id))) changedIds.add(record.id);
        for (const id of impact.effectiveEraseIds){
            const record = document.getObject(id);
            if (record.kind === 'entity') structuralEntity(document, id);
            else if (record.type === 'SEQEND') {
                if (record.payload.locked === true || record.payload.frozen === true || record.payload.visible === false) throw new KJValidationError('STRUCTURALEDIT attached sequence record must be visible and editable');
                structuralLayer(document, record.payload.layerId ?? document.getTable('layers')?.currentId, `STRUCTURALEDIT attached record layer for ${id}`);
            }
        }
    }
    if (changedIds.size > 64) throw new KJValidationError('STRUCTURALEDIT supports at most 64 total erased records, relayered entities and creations/reconnections, including affected memberships when creating');
    return {
        eraseIds,
        effectiveEraseIds: impact.effectiveEraseIds,
        reconnections,
        creations,
        relayer
    };
}
function applyStructuralEdit(context, args) {
    const prepared = prepareStructuralEdit(context.document, args);
    const erased = eraseEntities(context, {
        ids: prepared.eraseIds
    });
    const relayered = prepared.relayer?.ids.map((id)=>context.transaction.updateObject(id, {
            payload: {
                layerId: prepared.relayer.layerId
            }
        })) ?? [];
    const reconnected = prepared.reconnections.map((spec)=>context.transaction.createEntity(spec.type, spec.type === 'LINE' ? {
            start: spec.points[0],
            end: spec.points[1],
            layerId: spec.layerId
        } : {
            vertices: spec.points,
            closed: false,
            layerId: spec.layerId
        }, {
            id: spec.id,
            ownerId: context.document.spaces.modelSpaceId
        }));
    const created = prepared.creations.map((spec)=>context.transaction.createEntity(spec.type, spec.payload, {
            id: spec.id,
            ownerId: context.document.spaces.modelSpaceId
        }));
    return deepFreeze({
        semanticInference: 'none',
        effectiveEraseIds: [
            ...prepared.effectiveEraseIds
        ],
        erased,
        relayered,
        reconnected,
        ...created.length ? {
            created
        } : {}
    });
}
function leaderPoints(value) {
    if (!Array.isArray(value) || value.length < 2 || value.length > 4096) throw new KJValidationError('LEADER requires 2 to 4096 vertices');
    const points = value.map((point, index)=>vec3(point, `vertices[${index}]`));
    if (points.some((point, index)=>index > 0 && Math.hypot(point[0] - points[index - 1][0], point[1] - points[index - 1][1], point[2] - points[index - 1][2]) <= 1e-12)) throw new KJValidationError('LEADER consecutive vertices must be distinct');
    return points;
}
function leaderText(value) {
    const text = String(value ?? '');
    if (!text.trim() || text.length > 16384 || /\u0000/.test(text)) throw new KJValidationError('LEADER annotation text must be nonempty bounded Unicode text');
    return text;
}
function leaderTextStyle(document, value) {
    const table = document.getTable('textStyles');
    const id = value == null ? table?.currentId : String(value);
    if (!id || !table?.records.some((record)=>record.id === id)) throw new KJValidationError('LEADER text style must reference the text style table');
    return id;
}
function leaderTextRotation(value, fallback = 0) {
    const rotation = Number(value ?? fallback);
    if (!Number.isFinite(rotation)) throw new KJValidationError('LEADER text rotation must be finite');
    return rotation;
}
function leaderTextAttachment(value, fallback = 7) {
    const attachment = Number(value ?? fallback);
    if (!Number.isInteger(attachment) || attachment < 1 || attachment > 9) throw new KJValidationError('LEADER text attachment must be an integer from 1 to 9');
    return attachment;
}
function leaderTextWidth(value, fallback = null) {
    const width = value === undefined ? fallback == null ? null : Number(fallback) : value == null || value === '' ? null : Number(value);
    if (width !== null && (!Number.isFinite(width) || !(width > 0) || width > 1e12)) throw new KJValidationError('LEADER text width must be positive and finite');
    return width;
}
function createLeaderAnnotation(document, transaction, args) {
    const vertices = leaderPoints(args.vertices);
    const textPosition = vec3(args.textPosition ?? vertices.at(-1), 'textPosition');
    const text = leaderText(args.text);
    const height = Number(args.textHeight ?? args.height ?? 2.5);
    if (!Number.isFinite(height) || !(height > 0) || height > 1e12) throw new KJValidationError('LEADER text height must be positive and finite');
    const width = leaderTextWidth(args.width);
    const rotation = leaderTextRotation(args.rotation);
    const attachmentPoint = leaderTextAttachment(args.attachmentPoint);
    const styleId = leaderTextStyle(document, args.styleId);
    const ownerId = args.ownerId;
    const annotation = transaction.createEntity('MTEXT', {
        position: textPosition,
        text,
        height,
        rotation,
        attachmentPoint,
        styleId,
        ...width === null ? {} : {
            width
        },
        ...args.layerId == null ? {} : {
            layerId: args.layerId
        }
    }, {
        ...ownerId == null ? {} : {
            ownerId
        }
    });
    const leader = transaction.createEntity('LEADER', {
        vertices,
        textPosition,
        annotationId: annotation.id,
        ownsAnnotation: true,
        arrowEnabled: args.arrowEnabled !== false,
        annotationType: 0,
        pathType: 0,
        ...args.layerId == null ? {} : {
            layerId: args.layerId
        }
    }, {
        ownerId: annotation.ownerId
    });
    return {
        leader,
        annotation
    };
}
function editLeaderAnnotation(document, transaction, args) {
    const source = requiredEntity(document, args.id);
    if (source.type !== 'LEADER') throw new KJValidationError('LEADEREDIT requires a LEADER entity');
    if (source.payload.unresolvedLeaderAnnotation) throw new KJValidationError('LEADEREDIT cannot edit an unresolved DXF annotation reference');
    const annotation = source.payload.annotationId ? requiredEntity(document, source.payload.annotationId) : null;
    if (annotation && (annotation.type !== 'MTEXT' || annotation.ownerId !== source.ownerId)) throw new KJValidationError('LEADER annotation must reference MTEXT in the same drawing space');
    const vertices = args.vertices == null ? leaderPoints(source.payload.vertices) : leaderPoints(args.vertices);
    const textPosition = args.textPosition == null ? vec3(source.payload.textPosition ?? annotation?.payload.position ?? vertices.at(-1), 'textPosition') : vec3(args.textPosition, 'textPosition');
    const text = args.text == null ? leaderText(annotation?.payload.text ?? source.payload.text) : leaderText(args.text);
    const height = Number(args.textHeight ?? args.height ?? annotation?.payload.height ?? source.payload.textHeight ?? 2.5);
    if (!Number.isFinite(height) || !(height > 0) || height > 1e12) throw new KJValidationError('LEADER text height must be positive and finite');
    const styleId = leaderTextStyle(document, args.styleId ?? annotation?.payload.styleId ?? source.payload.styleId);
    const width = leaderTextWidth(args.width, annotation?.payload.width);
    const widthPatch = args.width === undefined && annotation?.payload.width === undefined ? {} : {
        width
    };
    const rotation = leaderTextRotation(args.rotation, Number(annotation?.payload.rotation ?? 0));
    const attachmentPoint = leaderTextAttachment(args.attachmentPoint, Number(annotation?.payload.attachmentPoint ?? 7));
    const layerId = args.layerId ?? source.payload.layerId;
    const updatedAnnotation = annotation ? transaction.updateObject(annotation.id, {
        payload: {
            position: textPosition,
            text,
            height,
            ...widthPatch,
            rotation,
            attachmentPoint,
            styleId,
            ...layerId == null ? {} : {
                layerId
            }
        }
    }) : transaction.createEntity('MTEXT', {
        position: textPosition,
        text,
        height,
        ...width === null ? {} : {
            width
        },
        rotation,
        attachmentPoint,
        styleId,
        ...layerId == null ? {} : {
            layerId
        }
    }, {
        ownerId: source.ownerId
    });
    const updatedLeader = transaction.updateObject(source.id, {
        payload: {
            vertices,
            textPosition,
            annotationId: updatedAnnotation.id,
            ownsAnnotation: annotation ? source.payload.ownsAnnotation : true,
            annotationType: annotation ? source.payload.annotationType ?? 0 : 0,
            arrowEnabled: args.arrowEnabled ?? source.payload.arrowEnabled ?? true,
            ...layerId == null ? {} : {
                layerId
            }
        }
    });
    return {
        leader: updatedLeader,
        annotation: updatedAnnotation
    };
}
function createBatchResources(document, transaction, resources, modelSpecs) {
    const fields = (value, expected)=>{
        if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== expected.length || expected.some((key)=>!Object.hasOwn(value, key))) throw new KJValidationError('CREATEBATCH resource fields do not match the declared format');
    };
    const resourceKeys = Object.keys(resources).sort();
    if (![
        'layers',
        'linetypes'
    ].every((key)=>resourceKeys.includes(key)) || resourceKeys.some((key)=>![
            'blocks',
            'dimensionStyles',
            'layers',
            'linetypes',
            'textStyles'
        ].includes(key))) throw new KJValidationError('CREATEBATCH resource fields do not match the declared format');
    const blocks = resources.blocks ?? [], textStyles = resources.textStyles ?? [], dimensionStyles = resources.dimensionStyles ?? [];
    for (const group of [
        resources.linetypes,
        resources.layers,
        textStyles,
        dimensionStyles
    ])if (!Array.isArray(group) || group.length > 32) throw new KJValidationError('CREATEBATCH resources allow at most 32 records per table');
    if (!Array.isArray(blocks) || blocks.length > MAX_BATCH_BLOCK_RECORDS) throw new KJValidationError(`CREATEBATCH resources allow at most ${MAX_BATCH_BLOCK_RECORDS} block records`);
    const totalBlockMembers = blocks.reduce((sum, block)=>sum + (Array.isArray(block.entities) ? block.entities.length : 0), 0);
    if (totalBlockMembers > MAX_BATCH_BLOCK_MEMBERS_TOTAL) throw new KJValidationError(`CREATEBATCH block resources allow at most ${MAX_BATCH_BLOCK_MEMBERS_TOTAL} total definition entities`);
    const ids = new Set(), linetypes = new Map(document.getTable('linetypes').records.filter((item)=>!item.erased).map((item)=>[
            item.id,
            item.name
        ]));
    const validateIdentity = (value, names)=>{
        if (typeof value.id !== 'string' || !value.id.trim() || value.id.length > 256 || value.id !== value.id.trim() || /[\u0000-\u001f\u007f]/.test(value.id) || [
            '__proto__',
            'constructor',
            'prototype'
        ].includes(value.id)) throw new KJValidationError('CREATEBATCH resource IDs must be bounded nonempty data strings');
        if (ids.has(value.id) || Object.hasOwn(document.snapshot().objects, value.id)) throw new KJValidationError('CREATEBATCH resource IDs must be new and globally unique');
        if (typeof value.name !== 'string' || !value.name.trim() || value.name.length > 128 || value.name !== value.name.trim() || /[\u0000-\u001f\u007f<>/\\":;?*|=]/.test(value.name)) throw new KJValidationError('CREATEBATCH resource names must be bounded table names');
        const name = normalizeName(value.name);
        if (names.has(name)) throw new KJValidationError('CREATEBATCH resources cannot overwrite an existing table name');
        ids.add(value.id);
        names.add(name);
    };
    const typeNames = new Set(document.getTable('linetypes').records.map((item)=>normalizeName(String(item.name))));
    for (const type of resources.linetypes){
        fields(type, [
            'id',
            'name',
            'pattern'
        ]);
        validateIdentity(type, typeNames);
        if ([
            'BYLAYER',
            'BYBLOCK'
        ].includes(normalizeName(type.name))) throw new KJValidationError('CREATEBATCH resource linetype names cannot shadow inheritance keywords');
        if (!Array.isArray(type.pattern) || type.pattern.length > 32 || type.pattern.some((segment)=>typeof segment !== 'number' || !Number.isFinite(segment) || Math.abs(segment) > 1e12)) throw new KJValidationError('CREATEBATCH linetype patterns must be a bounded sequence of native dash, gap, or point segments');
        const length = type.pattern.reduce((sum, segment)=>sum + Math.abs(segment), 0);
        if (type.pattern.length > 0 && !(length > 0) || !Number.isFinite(length)) throw new KJValidationError('CREATEBATCH nonempty linetype length must contain at least one finite non-point segment');
        linetypes.set(type.id, type.name);
    }
    const layerNames = new Set(document.getTable('layers').records.map((item)=>normalizeName(String(item.name))));
    for (const layer of resources.layers){
        fields(layer, [
            'id',
            'name',
            'color',
            'linetypeId',
            'lineweight'
        ]);
        validateIdentity(layer, layerNames);
        if (!Number.isInteger(layer.color) || layer.color < 1 || layer.color > 255) throw new KJValidationError('CREATEBATCH layer color must be an ACI integer from 1 to 255');
        if (!BATCH_LINEWEIGHTS.has(layer.lineweight)) throw new KJValidationError('CREATEBATCH layer lineweight must be a supported DXF hundredth-millimetre value');
        if (typeof layer.linetypeId !== 'string' || !linetypes.has(layer.linetypeId)) throw new KJValidationError('CREATEBATCH layer linetypeId must reference the linetype table');
    }
    const payload = (value, allowed, label)=>{
        if (!value || typeof value !== 'object' || Array.isArray(value) || ![
            Object.prototype,
            null
        ].includes(Object.getPrototypeOf(value))) throw new KJValidationError(`${label} payload must be a plain object`);
        const result = value;
        if (Object.keys(result).some((key)=>!allowed.includes(key))) throw new KJValidationError(`${label} payload contains an unsupported field`);
        return result;
    };
    const finiteField = (record, key, min, max, label, integer = false)=>{
        if (record[key] == null) return;
        const value = record[key];
        if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || integer && !Number.isInteger(value)) throw new KJValidationError(`${label}.${key} is invalid`);
    };
    const textStyleNames = new Set(document.getTable('textStyles').records.map((item)=>normalizeName(String(item.name))));
    for (const style of textStyles){
        fields(style, [
            'id',
            'name',
            'payload'
        ]);
        validateIdentity(style, textStyleNames);
        const record = payload(style.payload, [
            'fontFamily',
            'fontFile',
            'bigFontFile',
            'fixedHeight',
            'widthFactor',
            'obliqueAngle',
            'dxfFlags',
            'generationFlags',
            'lastHeight'
        ], 'CREATEBATCH text style');
        for (const key of [
            'fontFamily',
            'fontFile',
            'bigFontFile'
        ])if (record[key] != null && (typeof record[key] !== 'string' || String(record[key]).length > 512 || /[\u0000-\u001f\u007f]/.test(String(record[key])))) throw new KJValidationError(`CREATEBATCH text style ${key} must be bounded printable text or null`);
        finiteField(record, 'fixedHeight', 0, 1e12, 'CREATEBATCH text style');
        finiteField(record, 'widthFactor', 1e-12, 1e12, 'CREATEBATCH text style');
        finiteField(record, 'obliqueAngle', -Math.PI * 2, Math.PI * 2, 'CREATEBATCH text style');
        finiteField(record, 'dxfFlags', 0, 65535, 'CREATEBATCH text style', true);
        finiteField(record, 'generationFlags', 0, 65535, 'CREATEBATCH text style', true);
        finiteField(record, 'lastHeight', 0, 1e12, 'CREATEBATCH text style');
    }
    const dimensionStyleNames = new Set(document.getTable('dimensionStyles').records.map((item)=>normalizeName(String(item.name))));
    for (const style of dimensionStyles){
        fields(style, [
            'id',
            'name',
            'payload'
        ]);
        validateIdentity(style, dimensionStyleNames);
        const record = payload(style.payload, [
            'overallScale',
            'arrowSize',
            'extensionOffset',
            'baselineSpacing',
            'extensionBeyond',
            'rounding',
            'textHeight',
            'decimalPlaces',
            'angularDecimalPlaces',
            'angularUnits',
            'centerMarkSize',
            'textGap',
            'dxfFlags'
        ], 'CREATEBATCH dimension style');
        for (const key of [
            'arrowSize',
            'extensionOffset',
            'baselineSpacing',
            'extensionBeyond',
            'rounding',
            'textGap'
        ])finiteField(record, key, 0, 1e12, 'CREATEBATCH dimension style');
        for (const key of [
            'overallScale',
            'textHeight'
        ])finiteField(record, key, 1e-12, 1e12, 'CREATEBATCH dimension style');
        finiteField(record, 'centerMarkSize', -1e12, 1e12, 'CREATEBATCH dimension style');
        finiteField(record, 'decimalPlaces', 0, 8, 'CREATEBATCH dimension style', true);
        finiteField(record, 'angularDecimalPlaces', -1, 8, 'CREATEBATCH dimension style', true);
        finiteField(record, 'angularUnits', 0, 3, 'CREATEBATCH dimension style', true);
        finiteField(record, 'dxfFlags', 0, 65535, 'CREATEBATCH dimension style', true);
    }
    const blockNames = new Set(document.getTable('blockRecords').records.map((item)=>normalizeName(String(item.name))));
    const blockIds = new Set([
        ...document.getTable('blockRecords').records.filter((item)=>!item.erased).map((item)=>item.id),
        ...blocks.map((block)=>block.id)
    ]);
    const blockEdges = new Map(blocks.map((block)=>[
            block.id,
            block.entities.filter((spec)=>normalizeName(spec.type) === 'INSERT').map((spec)=>String(spec.payload?.blockRecordId ?? ''))
        ]));
    const blockVisit = new Set(), blockStack = new Set();
    const visitBlock = (id)=>{
        if (blockStack.has(id)) throw new KJValidationError('CREATEBATCH block resources cannot contain nested cycles');
        if (blockVisit.has(id)) return;
        blockStack.add(id);
        for (const child of blockEdges.get(id) ?? [])if (blockEdges.has(child)) visitBlock(child);
        blockStack.delete(id);
        blockVisit.add(id);
    };
    const explicitEntityIds = new Set();
    const validateExplicitEntityId = (spec, label, required)=>{
        const id = spec.options?.id;
        if (id == null && !required) return;
        if (typeof id !== 'string' || !id.trim() || id !== id.trim() || id.length > 256 || /[\u0000-\u001f\u007f]/.test(id) || [
            '__proto__',
            'constructor',
            'prototype'
        ].includes(id)) throw new KJValidationError(`${label} requires a bounded entity id`);
        if (ids.has(id) || explicitEntityIds.has(id) || Object.hasOwn(document.snapshot().objects, id)) throw new KJValidationError('CREATEBATCH resource and entity IDs must be globally unique');
        explicitEntityIds.add(id);
    };
    for (const [index, block] of blocks.entries()){
        fields(block, [
            'id',
            'name',
            'basePoint',
            'entities'
        ]);
        validateIdentity(block, blockNames);
        vec3(block.basePoint, `CREATEBATCH resources.blocks[${index}].basePoint`);
        if (!Array.isArray(block.entities) || block.entities.length > MAX_BATCH_BLOCK_MEMBERS_PER_DEFINITION) throw new KJValidationError(`CREATEBATCH blocks require at most ${MAX_BATCH_BLOCK_MEMBERS_PER_DEFINITION} definition entities`);
        for (const [memberIndex, spec] of block.entities.entries()){
            fields(spec, [
                'type',
                'payload',
                'options'
            ]);
            if (typeof spec.type !== 'string' || !spec.type.trim()) throw new KJValidationError('CREATEBATCH block entity type is required');
            if ([
                'ATTRIB',
                'SEQEND'
            ].includes(normalizeName(spec.type))) throw new KJValidationError('CREATEBATCH blocks do not support attached entities');
            if (normalizeName(spec.type) === 'INSERT') {
                const blockRecordId = spec.payload?.blockRecordId;
                if (typeof blockRecordId !== 'string' || !blockIds.has(blockRecordId)) throw new KJValidationError('CREATEBATCH nested INSERT blockRecordId must reference a declared or existing block definition');
            }
            fields(spec.options, [
                'id'
            ]);
            validateExplicitEntityId(spec, `CREATEBATCH resources.blocks[${index}].entities[${memberIndex}]`, true);
            if (spec.payload?.layerId !== undefined && !new Set([
                ...document.getTable('layers').records.filter((item)=>!item.erased).map((item)=>item.id),
                ...resources.layers.map((item)=>item.id)
            ]).has(String(spec.payload.layerId))) throw new KJValidationError('CREATEBATCH block entity layerId must reference the layer table');
            if (spec.payload?.linetypeId !== undefined && !linetypes.has(String(spec.payload.linetypeId))) throw new KJValidationError('CREATEBATCH block entity linetypeId must reference the linetype table');
            if (spec.payload?.lineweight !== undefined && !BATCH_LINEWEIGHTS.has(Number(spec.payload.lineweight))) throw new KJValidationError('CREATEBATCH block entity lineweight must be supported');
            if (resources.textStyles != null && [
                'TEXT',
                'MTEXT',
                'ATTDEF',
                'ATTRIB'
            ].includes(normalizeName(spec.type)) && spec.payload?.styleId !== undefined && !new Set([
                ...document.getTable('textStyles').records.filter((item)=>!item.erased).map((item)=>item.id),
                ...textStyles.map((item)=>item.id)
            ]).has(String(spec.payload.styleId))) throw new KJValidationError('CREATEBATCH block text styleId must reference the text style table');
            if (resources.dimensionStyles != null && [
                'DIMENSION',
                'TOLERANCE'
            ].includes(normalizeName(spec.type)) && spec.payload?.styleId !== undefined && !new Set([
                ...document.getTable('dimensionStyles').records.filter((item)=>!item.erased).map((item)=>item.id),
                ...dimensionStyles.map((item)=>item.id)
            ]).has(String(spec.payload.styleId))) throw new KJValidationError('CREATEBATCH block dimension styleId must reference the dimension style table');
            if (normalizeName(spec.type) === 'INSERT') {
                if (spec.payload?.attributeIds?.length || spec.payload?.sequenceEndId != null || spec.payload?.parentInsertId != null) throw new KJValidationError('CREATEBATCH nested INSERT cannot supply attached entity relationships');
            } else if (Object.keys(spec.payload ?? {}).some((key)=>BLOCK_RELATION_FIELDS.has(key))) throw new KJValidationError('CREATEBATCH block entities cannot supply ownership or attachment relationships');
        }
        visitBlock(block.id);
    }
    for (const spec of modelSpecs)validateExplicitEntityId(spec, 'CREATEBATCH entity', false);
    for (const type of resources.linetypes)transaction.upsertTableRecord('linetypes', {
        id: type.id,
        name: type.name,
        type: 'LINETYPE',
        payload: {
            description: '',
            pattern: clone(type.pattern),
            totalPatternLength: type.pattern.reduce((sum, segment)=>sum + Math.abs(segment), 0),
            dxfFlags: 0
        }
    });
    for (const layer of resources.layers)transaction.upsertTableRecord('layers', {
        id: layer.id,
        name: layer.name,
        type: 'LAYER',
        payload: {
            color: layer.color,
            linetypeId: layer.linetypeId,
            linetypeName: linetypes.get(layer.linetypeId),
            lineweight: layer.lineweight,
            visible: true,
            frozen: false,
            locked: false,
            plottable: true
        }
    });
    for (const style of textStyles)transaction.upsertTableRecord('textStyles', {
        id: style.id,
        name: style.name,
        type: 'TEXT_STYLE',
        payload: clone(style.payload)
    });
    for (const style of dimensionStyles)transaction.upsertTableRecord('dimensionStyles', {
        id: style.id,
        name: style.name,
        type: 'DIM_STYLE',
        payload: clone(style.payload)
    });
    const created = [];
    const blockRecords = new Map(blocks.map((block)=>[
            block.id,
            transaction.upsertTableRecord('blockRecords', {
                id: block.id,
                name: block.name,
                type: 'BLOCK_RECORD',
                payload: {
                    entityIds: [],
                    isSpace: false,
                    basePoint: vec3(block.basePoint, 'block basePoint'),
                    description: null
                }
            })
        ]));
    for (const block of blocks){
        const record = blockRecords.get(block.id);
        for (const spec of block.entities)created.push(transaction.createEntity(spec.type, clone(spec.payload ?? {}), {
            id: String(spec.options.id),
            ownerId: record.id
        }));
    }
    return created;
}
function validateBatchLayout(document, input, args) {
    if (input === undefined) return null;
    const exact = (value, keys, label)=>{
        if (!value || typeof value !== 'object' || Array.isArray(value) || ![
            Object.prototype,
            null
        ].includes(Object.getPrototypeOf(value))) throw new KJValidationError(`${label} must be a plain object`);
        const record = value, actual = Object.keys(record);
        if (actual.length !== keys.length || actual.some((key)=>!keys.includes(key))) throw new KJValidationError(`${label} fields do not match the declared format`);
        return record;
    };
    const layout = exact(input, [
        'id',
        'blockRecordId',
        'name',
        'dxfPlotSettings',
        'viewport'
    ], 'CREATEBATCH layout');
    const name = String(layout.name ?? '');
    if (!name.trim() || name !== name.trim() || name.length > 128 || /[\u0000-\u001f\u007f<>/\\":;?*|=]/.test(name)) throw new KJValidationError('CREATEBATCH layout name must be a bounded table name');
    if (document.snapshot().spaces.layoutIds.some((id)=>normalizeName(document.getObject(id)?.name) === normalizeName(name))) throw new KJValidationError(`CREATEBATCH layout already exists: ${name}`);
    const settingKeys = [
        'paperWidth',
        'paperHeight',
        'marginLeft',
        'marginBottom',
        'marginRight',
        'marginTop',
        'originX',
        'originY',
        'scaleNumerator',
        'scaleDenominator',
        'flags',
        'paperUnits',
        'rotation',
        'plotType'
    ];
    const settingRecord = exact(layout.dxfPlotSettings, settingKeys, 'CREATEBATCH layout.dxfPlotSettings');
    validatePlotSettings(settingRecord);
    const settings = clone(settingRecord);
    if (settings.paperUnits !== 1) throw new KJValidationError('CREATEBATCH physical layout requires millimeter paper units');
    if (settings.plotType !== 5) throw new KJValidationError('CREATEBATCH physical layout must plot the paper layout');
    if (settings.rotation !== 0 || settings.flags !== 0 || settings.originX !== 0 || settings.originY !== 0 || settings.scaleNumerator !== 1 || settings.scaleDenominator !== 1) {
        throw new KJValidationError('CREATEBATCH physical layout requires unrotated 1:1 paper output at the paper origin');
    }
    const paperValues = [
        settings.paperWidth,
        settings.paperHeight,
        settings.marginLeft,
        settings.marginRight,
        settings.marginTop,
        settings.marginBottom
    ];
    if (!paperValues.every((value)=>typeof value === 'number' && Number.isFinite(value)) || !(settings.paperWidth > 0) || !(settings.paperHeight > 0) || settings.marginLeft < 0 || settings.marginRight < 0 || settings.marginTop < 0 || settings.marginBottom < 0 || settings.marginLeft + settings.marginRight >= settings.paperWidth || settings.marginTop + settings.marginBottom >= settings.paperHeight) {
        throw new KJValidationError('CREATEBATCH physical layout paper and margins must define a positive printable area');
    }
    const viewportRecord = exact(layout.viewport, [
        'id',
        'center',
        'width',
        'height',
        'viewCenter',
        'viewHeight',
        'twistAngle',
        'modelUnits',
        'scaleDenominator'
    ], 'CREATEBATCH layout.viewport');
    const layoutId = String(layout.id ?? ''), blockRecordId = String(layout.blockRecordId ?? ''), id = String(viewportRecord.id ?? '');
    const validId = (value)=>Boolean(value.trim()) && value === value.trim() && value.length <= 256 && !/[\u0000-\u001f\u007f]/.test(value) && ![
            '__proto__',
            'constructor',
            'prototype'
        ].includes(value);
    if (!validId(layoutId) || !validId(blockRecordId) || !validId(id) || new Set([
        layoutId,
        blockRecordId,
        id
    ]).size !== 3) throw new KJValidationError('CREATEBATCH layout and viewport require distinct bounded object IDs');
    const occupiedIds = new Set([
        ...Object.keys(document.snapshot().objects),
        ...(args.resources?.linetypes ?? []).map((record)=>record.id),
        ...(args.resources?.layers ?? []).map((record)=>record.id),
        ...(args.resources?.blocks ?? []).flatMap((block)=>[
                block.id,
                ...block.entities.map((entity)=>String(entity.options?.id ?? ''))
            ]),
        ...(args.entities ?? []).map((entity)=>String(entity.options?.id ?? '')).filter(Boolean)
    ]);
    if ([
        layoutId,
        blockRecordId,
        id
    ].some((value)=>occupiedIds.has(value))) throw new KJValidationError('CREATEBATCH layout and viewport IDs must be globally unique');
    const center = vec3(viewportRecord.center, 'CREATEBATCH layout.viewport.center'), viewCenter = vec3(viewportRecord.viewCenter, 'CREATEBATCH layout.viewport.viewCenter');
    const width = Number(viewportRecord.width), height = Number(viewportRecord.height), viewHeight = Number(viewportRecord.viewHeight), twistAngle = Number(viewportRecord.twistAngle);
    if (![
        width,
        height,
        viewHeight
    ].every((value)=>Number.isFinite(value) && value > 0) || !Number.isFinite(twistAngle)) throw new KJValidationError('CREATEBATCH layout viewport dimensions and view must be finite and positive');
    if (Math.abs(center[2]) > 1e-9 || Math.abs(viewCenter[2]) > 1e-9) throw new KJValidationError('CREATEBATCH layout viewport supports planar centers only');
    const printableMinimumX = settings.marginLeft, printableMaximumX = settings.paperWidth - settings.marginRight;
    const printableMinimumY = settings.marginBottom, printableMaximumY = settings.paperHeight - settings.marginTop;
    if (center[0] - width / 2 < printableMinimumX - 1e-9 || center[0] + width / 2 > printableMaximumX + 1e-9 || center[1] - height / 2 < printableMinimumY - 1e-9 || center[1] + height / 2 > printableMaximumY + 1e-9) {
        throw new KJValidationError('CREATEBATCH layout viewport must fit inside the printable paper area');
    }
    const modelUnits = String(viewportRecord.modelUnits), documentUnits = String(document.snapshot().header.units);
    const millimetersPerUnit = {
        millimeter: 1,
        meter: 1_000,
        inch: 25.4,
        foot: 304.8
    };
    if (!Object.hasOwn(millimetersPerUnit, modelUnits) || modelUnits !== documentUnits) throw new KJValidationError('CREATEBATCH layout viewport modelUnits must match the supported document units');
    const scaleDenominator = Number(viewportRecord.scaleDenominator);
    if (!Number.isFinite(scaleDenominator) || scaleDenominator <= 0 || scaleDenominator > 1_000_000_000) throw new KJValidationError('CREATEBATCH layout viewport scaleDenominator must be finite and positive');
    const actualPaperMillimetersPerDrawingUnit = height / viewHeight;
    const requiredPaperMillimetersPerDrawingUnit = millimetersPerUnit[modelUnits] / scaleDenominator;
    if (Math.abs(actualPaperMillimetersPerDrawingUnit - requiredPaperMillimetersPerDrawingUnit) > Math.max(1e-10, requiredPaperMillimetersPerDrawingUnit * 1e-9)) {
        throw new KJValidationError('CREATEBATCH layout viewport geometry does not match its declared physical scale');
    }
    return {
        id: layoutId,
        blockRecordId,
        name,
        settings,
        viewport: {
            id,
            center,
            width,
            height,
            viewCenter,
            viewHeight,
            twistAngle
        }
    };
}
function createBatchLayout(transaction, layout) {
    const record = transaction.createLayout({
        id: layout.id,
        blockRecordId: layout.blockRecordId,
        name: layout.name,
        paper: {
            width: layout.settings.paperWidth,
            height: layout.settings.paperHeight,
            unit: 'mm'
        },
        dxfPlotSettings: layout.settings
    });
    const ownerId = String(record.payload.blockRecordId);
    const viewport = transaction.createEntity('VIEWPORT', {
        center: layout.viewport.center,
        width: layout.viewport.width,
        height: layout.viewport.height,
        viewCenter: layout.viewport.viewCenter,
        viewHeight: layout.viewport.viewHeight,
        twistAngle: layout.viewport.twistAngle,
        frozenLayerIds: []
    }, {
        id: layout.viewport.id,
        ownerId
    });
    transaction.updateObject(record.id, {
        payload: {
            viewportIds: [
                viewport.id
            ]
        }
    });
    return viewport;
}
function validateBatchAttributeSequences(document, args, specs) {
    const result = new Map();
    if (!specs.some((spec)=>spec?.attributeSequence != null)) return result;
    const plain = (value, label)=>{
        if (!value || typeof value !== 'object' || Array.isArray(value) || ![
            Object.prototype,
            null
        ].includes(Object.getPrototypeOf(value))) throw new KJValidationError(`${label} must be a plain object`);
        return value;
    };
    const exact = (value, keys, label)=>{
        const record = plain(value, label), actual = Object.keys(record);
        if (actual.length !== keys.length || actual.some((key)=>!keys.includes(key))) throw new KJValidationError(`${label} fields do not match the declared format`);
        return record;
    };
    const validId = (value, label)=>{
        const id = String(value ?? '');
        if (!id.trim() || id !== id.trim() || id.length > 256 || /[\u0000-\u001f\u007f]/u.test(id) || [
            '__proto__',
            'constructor',
            'prototype'
        ].includes(id)) throw new KJValidationError(`${label} requires a bounded object id`);
        return id;
    };
    const occupied = new Set(Object.keys(document.snapshot().objects));
    const reserve = (value, label)=>{
        const id = validId(value, label);
        if (occupied.has(id)) throw new KJValidationError(`${label} must be globally unique`);
        occupied.add(id);
        return id;
    };
    for (const resource of [
        ...args.resources?.linetypes ?? [],
        ...args.resources?.layers ?? [],
        ...args.resources?.textStyles ?? [],
        ...args.resources?.dimensionStyles ?? []
    ])reserve(resource.id, 'CREATEBATCH resource id');
    for (const block of args.resources?.blocks ?? []){
        reserve(block.id, 'CREATEBATCH block id');
        for (const member of block.entities ?? [])if (member.options?.id != null) reserve(member.options.id, 'CREATEBATCH block member id');
    }
    for (const spec of specs)if (spec.options?.id != null) reserve(spec.options.id, 'CREATEBATCH entity id');
    if (args.layout) {
        reserve(args.layout.id, 'CREATEBATCH layout id');
        reserve(args.layout.blockRecordId, 'CREATEBATCH layout block id');
        reserve(args.layout.viewport.id, 'CREATEBATCH viewport id');
    }
    const layers = new Set([
        ...document.getTable('layers').records.filter((item)=>!item.erased).map((item)=>item.id),
        ...(args.resources?.layers ?? []).map((item)=>item.id)
    ]);
    const linetypes = new Set([
        ...document.getTable('linetypes').records.filter((item)=>!item.erased).map((item)=>item.id),
        ...(args.resources?.linetypes ?? []).map((item)=>item.id)
    ]);
    const textStyles = new Set([
        ...document.getTable('textStyles').records.filter((item)=>!item.erased).map((item)=>item.id),
        ...(args.resources?.textStyles ?? []).map((item)=>item.id)
    ]);
    for (const [index, spec] of specs.entries()){
        if (spec.attributeSequence == null) continue;
        const label = `CREATEBATCH entities[${index}].attributeSequence`;
        if (normalizeName(spec.type) !== 'INSERT') throw new KJValidationError(`${label} is only valid for INSERT`);
        if (spec.options?.id == null) throw new KJValidationError(`${label} requires an explicit INSERT id`);
        const suppliedIds = spec.payload?.attributeIds;
        if (suppliedIds?.length || spec.payload?.sequenceEndId != null || spec.payload?.parentInsertId != null) throw new KJValidationError(`${label} owns the complete attached relationship`);
        const sequence = exact(spec.attributeSequence, [
            'attributes',
            'sequenceEnd'
        ], label);
        if (!Array.isArray(sequence.attributes) || !sequence.attributes.length || sequence.attributes.length > 64) throw new KJValidationError(`${label}.attributes must contain 1 to 64 items`);
        const attributes = sequence.attributes.map((value, attributeIndex)=>{
            const attributeLabel = `${label}.attributes[${attributeIndex}]`, attribute = exact(value, [
                'id',
                'payload'
            ], attributeLabel);
            const id = reserve(attribute.id, `${attributeLabel}.id`), payload = plain(attribute.payload, `${attributeLabel}.payload`);
            if (Object.hasOwn(payload, 'parentInsertId') || Object.hasOwn(payload, 'attributeIds') || Object.hasOwn(payload, 'sequenceEndId')) throw new KJValidationError(`${attributeLabel}.payload cannot supply relationship fields`);
            if (payload.layerId != null && !layers.has(String(payload.layerId))) throw new KJValidationError(`${attributeLabel}.payload.layerId must reference the layer table`);
            if (payload.linetypeId != null && !linetypes.has(String(payload.linetypeId))) throw new KJValidationError(`${attributeLabel}.payload.linetypeId must reference the linetype table`);
            if (payload.lineweight != null && !BATCH_LINEWEIGHTS.has(Number(payload.lineweight))) throw new KJValidationError(`${attributeLabel}.payload.lineweight must be supported`);
            if (payload.styleId != null && !textStyles.has(String(payload.styleId))) throw new KJValidationError(`${attributeLabel}.payload.styleId must reference the text style table`);
            return {
                id,
                payload: clone(payload)
            };
        });
        const end = plain(sequence.sequenceEnd, `${label}.sequenceEnd`), endKeys = Object.keys(end);
        if (!Object.hasOwn(end, 'id') || !Object.hasOwn(end, 'dxfOwnerMode') || endKeys.some((key)=>![
                'id',
                'dxfOwnerMode',
                'layerId'
            ].includes(key))) throw new KJValidationError(`${label}.sequenceEnd fields do not match the declared format`);
        if (![
            'insert',
            'space'
        ].includes(String(end.dxfOwnerMode))) throw new KJValidationError(`${label}.sequenceEnd.dxfOwnerMode must be insert or space`);
        if (end.layerId != null && !layers.has(String(end.layerId))) throw new KJValidationError(`${label}.sequenceEnd.layerId must reference the layer table`);
        result.set(spec, {
            attributes,
            sequenceEnd: {
                id: reserve(end.id, `${label}.sequenceEnd.id`),
                dxfOwnerMode: end.dxfOwnerMode,
                ...end.layerId == null ? {} : {
                    layerId: String(end.layerId)
                }
            }
        });
    }
    return result;
}
function validateBatchPointDisplay(value) {
    if (value === undefined) return undefined;
    if (!value || typeof value !== 'object' || Array.isArray(value) || ![
        Object.prototype,
        null
    ].includes(Object.getPrototypeOf(value))) throw new KJValidationError('CREATEBATCH systemVariables must be a plain object');
    const source = value, keys = Object.keys(source);
    if (!keys.length || keys.some((key)=>![
            'PDMODE',
            'PDSIZE'
        ].includes(key))) throw new KJValidationError('CREATEBATCH systemVariables accept only PDMODE and PDSIZE');
    const result = {};
    if (Object.hasOwn(source, 'PDMODE')) {
        const mode = source.PDMODE;
        if (typeof mode !== 'number' || !Number.isInteger(mode) || mode < 0 || mode > 100 || (mode & 31) > 4 || ![
            0,
            32,
            64,
            96
        ].includes(mode & ~31)) throw new KJValidationError('CREATEBATCH PDMODE must be a legal point-display mode');
        result.PDMODE = mode;
    }
    if (Object.hasOwn(source, 'PDSIZE')) {
        const size = source.PDSIZE;
        if (typeof size !== 'number' || !Number.isFinite(size) || size < -100 || size > 1_000_000) throw new KJValidationError('CREATEBATCH PDSIZE must be finite from -100 to 1000000');
        result.PDSIZE = size;
    }
    return result;
}
export function createEntityBatch({ document, transaction }, args = {}) {
    if (!document._ownsTransaction(transaction)) throw new KJValidationError('CREATEBATCH needs an active transaction on the supplied document');
    const pointDisplay = validateBatchPointDisplay(args.systemVariables);
    const specs = args.entities;
    if (!Array.isArray(specs) || !specs.length) throw new KJValidationError('CREATEBATCH requires at least one entity');
    const blockMemberCount = args.resources?.blocks?.reduce((sum, block)=>sum + (Array.isArray(block.entities) ? block.entities.length : 0), 0) ?? 0;
    const attributeSequenceCount = specs.reduce((sum, spec)=>sum + (Array.isArray(spec.attributeSequence?.attributes) ? spec.attributeSequence.attributes.length + 1 : 0), 0);
    if (specs.length + blockMemberCount + attributeSequenceCount + (args.layout ? 1 : 0) > 100000) throw new KJValidationError('CREATEBATCH exceeds the 100000 entity safety limit');
    if (Object.hasOwn(args, 'replaceIds')) {
        const ids = args.replaceIds;
        if (!Array.isArray(ids) || ids.length > 4096 || new Set(ids).size !== ids.length) {
            throw new KJValidationError('CREATEBATCH requires at most 4096 distinct replacement IDs');
        }
        for (const id of ids){
            const old = typeof id === 'string' && id.trim() ? transaction.getObject(id) : null;
            if (!old || old.erased || old.kind !== 'entity' || old.ownerId !== document.spaces.modelSpaceId || old.payload.editable === false) {
                throw new KJValidationError('CREATEBATCH replacement must be a live editable model-space entity');
            }
            const layer = transaction.getObject(effectiveEntityLayerId(document, old));
            if (!layer || layer.erased || [
                old.payload,
                layer.payload
            ].some((p)=>p.locked === true || p.frozen === true || p.visible === false)) {
                throw new KJValidationError('CREATEBATCH replacement is locked, frozen, hidden or missing its layer');
            }
        }
        if (ids.length) eraseEntities({
            document,
            transaction
        }, {
            ids: [
                ...ids
            ]
        });
    }
    const attributeSequences = validateBatchAttributeSequences(document, args, specs);
    const batchLayout = validateBatchLayout(document, args.layout, args);
    const created = [];
    if (Object.hasOwn(args, 'resources')) {
        created.push(...createBatchResources(document, transaction, args.resources, specs));
        const tableIds = (table)=>new Set([
                ...document.getTable(table).records.filter((item)=>!item.erased).map((item)=>item.id),
                ...(args.resources[table] ?? []).map((item)=>item.id)
            ]);
        const layers = tableIds('layers'), linetypes = tableIds('linetypes'), textStyles = tableIds('textStyles'), dimensionStyles = tableIds('dimensionStyles');
        for (const spec of specs){
            if (spec?.payload?.layerId !== undefined && !layers.has(spec.payload.layerId)) throw new KJValidationError('CREATEBATCH entity layerId must reference the layer table');
            if (spec?.payload?.linetypeId !== undefined && !linetypes.has(spec.payload.linetypeId)) throw new KJValidationError('CREATEBATCH entity linetypeId must reference the linetype table');
            if (spec?.payload?.lineweight !== undefined && !BATCH_LINEWEIGHTS.has(spec.payload.lineweight)) throw new KJValidationError('CREATEBATCH entity lineweight must be a supported DXF hundredth-millimetre value');
            if (args.resources?.textStyles != null && [
                'TEXT',
                'MTEXT',
                'ATTDEF',
                'ATTRIB'
            ].includes(normalizeName(spec?.type)) && spec?.payload?.styleId !== undefined && !textStyles.has(String(spec.payload.styleId))) throw new KJValidationError('CREATEBATCH text styleId must reference the text style table');
            if (args.resources?.dimensionStyles != null && [
                'DIMENSION',
                'TOLERANCE'
            ].includes(normalizeName(spec?.type)) && spec?.payload?.styleId !== undefined && !dimensionStyles.has(String(spec.payload.styleId))) throw new KJValidationError('CREATEBATCH dimension styleId must reference the dimension style table');
            if (normalizeName(String(spec?.type ?? '')) === 'INSERT') {
                const blockId = String(spec?.payload?.blockRecordId ?? '');
                const block = transaction.getObject(blockId);
                if (!block || block.kind !== 'block-record' || block.payload.isSpace === true) throw new KJValidationError('CREATEBATCH INSERT blockRecordId must reference a reusable block definition');
                if (spec?.payload?.attributeIds?.length || spec?.payload?.sequenceEndId != null || spec?.payload?.parentInsertId != null) throw new KJValidationError('CREATEBATCH INSERT cannot supply attached entity relationships');
            }
        }
    }
    const layerIds = new Map(document.getTable('layers').records.map((record)=>[
            String(record.name).toUpperCase(),
            record.id
        ]));
    const currentDimensionStyleId = document.getTable('dimensionStyles')?.currentId;
    const currentDimensionStyleName = currentDimensionStyleId ? document.getObject(currentDimensionStyleId)?.name ?? 'STANDARD' : 'STANDARD';
    const currentTextStyleId = document.getTable('textStyles')?.currentId;
    for (const layer of args.resources?.layers ?? [])layerIds.set(layer.name.toUpperCase(), layer.id);
    for (const spec of specs){
        if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw new KJValidationError('CREATEBATCH entity specs must be objects');
        const layerName = String(spec.layerName ?? '0').trim() || '0';
        const layerKey = layerName.toUpperCase();
        let layerId = spec.payload?.layerId ?? layerIds.get(layerKey);
        if (!layerId) {
            if (Object.hasOwn(args, 'resources')) throw new KJValidationError('CREATEBATCH resource batches require an existing or explicitly declared layer');
            const layer = transaction.upsertTableRecord('layers', {
                name: layerName,
                type: 'LAYER',
                payload: {
                    color: spec.layer?.color ?? 7,
                    visible: spec.layer?.visible !== false,
                    frozen: Boolean(spec.layer?.frozen),
                    locked: Boolean(spec.layer?.locked),
                    plottable: spec.layer?.plottable !== false
                }
            });
            layerId = layer.id;
            layerIds.set(layerKey, layerId);
        }
        const payload = {
            ...clone(spec.payload ?? {}),
            layerId
        };
        if (normalizeName(spec.type) === 'DIMENSION' && payload.styleId === undefined && currentDimensionStyleId) {
            payload.styleId = currentDimensionStyleId;
            payload.styleName = currentDimensionStyleName;
        }
        if ([
            'TEXT',
            'MTEXT',
            'ATTDEF',
            'ATTRIB'
        ].includes(normalizeName(spec.type)) && payload.styleId === undefined && currentTextStyleId) payload.styleId = currentTextStyleId;
        const entity = transaction.createEntity(spec.type, payload, spec.options ?? {});
        const sequence = attributeSequences.get(spec);
        if (!sequence) {
            created.push(entity);
            continue;
        }
        const attributes = sequence.attributes.map((attribute)=>transaction.createEntity('ATTRIB', {
                ...attribute.payload,
                parentInsertId: entity.id
            }, {
                id: attribute.id,
                ownerId: entity.ownerId
            }));
        const sequenceLayerId = sequence.sequenceEnd.layerId ?? entity.payload.layerId;
        const sequenceEnd = transaction.createObject({
            id: sequence.sequenceEnd.id,
            kind: 'custom',
            type: 'SEQEND',
            ownerId: entity.id,
            payload: {
                dxfOwnerMode: sequence.sequenceEnd.dxfOwnerMode,
                ...sequenceLayerId == null ? {} : {
                    layerId: sequenceLayerId
                }
            }
        });
        const updated = transaction.updateObject(entity.id, {
            payload: {
                attributeIds: attributes.map((attribute)=>attribute.id),
                sequenceEndId: sequenceEnd.id
            }
        });
        created.push(updated, ...attributes, sequenceEnd);
    }
    if (pointDisplay?.PDMODE !== undefined) transaction.setSystemVariable('PDMODE', pointDisplay.PDMODE);
    if (pointDisplay?.PDSIZE !== undefined) transaction.setSystemVariable('PDSIZE', pointDisplay.PDSIZE);
    if (batchLayout) created.push(createBatchLayout(transaction, batchLayout));
    if (Object.hasOwn(args, 'geologySource')) {
        const draft = new GeologyRecipeDocument(JSON.parse(JSON.stringify(transaction._draft())));
        const recipe = createGeologyDrawingRecipe(draft, args.geologySource);
        const key = `geology-drawing-recipe:${recipe.drawingId}`;
        if (Object.hasOwn(draft.snapshot().opaquePayloads, key)) throw new KJValidationError('Geology source recipe is already registered');
        transaction.putOpaquePayload(key, recipe);
    }
    return created;
}
function requiredEntity(document, id) {
    const entity = document?.getObject(String(id));
    if (!entity || entity.kind !== 'entity') throw new KJValidationError(`Entity does not exist: ${id}`);
    return entity;
}
const BLOCK_RELATION_FIELDS = new Set([
    'blockRecordId',
    'attributeIds',
    'sequenceEndId',
    'parentInsertId'
]);
function payloadPatch(value, command) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new KJValidationError(`${command} requires patch.payload`);
    const patchKeys = Object.keys(value);
    if (patchKeys.length !== 1 || patchKeys[0] !== 'payload') throw new KJValidationError(`${command} accepts only patch.payload`);
    const payload = value.payload;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || !Object.keys(payload).length) throw new KJValidationError(`${command} requires a non-empty patch.payload`);
    if (Object.keys(payload).length > 64) throw new KJValidationError(`${command} patch.payload supports at most 64 fields`);
    for (const field of Object.keys(payload))if (BLOCK_RELATION_FIELDS.has(field)) {
        throw new KJValidationError(`${command} cannot change structural field ${field}`);
    }
    return clone(payload);
}
function assertGenericPropertyBoundary(document, id, patch) {
    const entity = document.getObject(String(id));
    if (!entity || entity.kind !== 'entity' || !patch?.payload) return;
    const owner = document.getObject(String(entity.ownerId ?? ''));
    if (owner?.kind === 'block-record' && owner.payload.isSpace !== true) {
        throw new KJValidationError('PROPERTIES cannot modify block definition members; use BLOCKDEFINITIONUPDATE with the explicit definition id');
    }
    if (entity.type === 'INSERT') {
        for (const field of Object.keys(patch.payload))if (BLOCK_RELATION_FIELDS.has(field)) {
            throw new KJValidationError(`PROPERTIES cannot change INSERT structural field ${field}; use the explicit block commands`);
        }
    }
}
function updateBlockInstance({ document, transaction }, args) {
    const instance = requiredEntity(document, args.id);
    if (instance.type !== 'INSERT') throw new KJValidationError('BLOCKINSTANCEUPDATE requires an INSERT id');
    const owner = document.getObject(String(instance.ownerId ?? ''));
    if (owner?.kind === 'block-record' && owner.payload.isSpace !== true) {
        throw new KJValidationError('BLOCKINSTANCEUPDATE cannot edit a nested INSERT stored in a shared definition; use BLOCKDEFINITIONUPDATE');
    }
    const patch = args.patch == null ? null : payloadPatch(args.patch, 'BLOCKINSTANCEUPDATE');
    const values = args.attributeValues;
    if (patch == null && values == null) throw new KJValidationError('BLOCKINSTANCEUPDATE requires patch.payload or attributeValues');
    if (patch && Object.hasOwn(patch, 'attributes') && (instance.payload.attributeIds?.length || instance.payload.sequenceEndId)) {
        throw new KJValidationError('BLOCKINSTANCEUPDATE edits native attached values through attributeValues; payload.attributes is legacy-only');
    }
    if (values != null && (typeof values !== 'object' || Array.isArray(values))) throw new KJValidationError('BLOCKINSTANCEUPDATE attributeValues must be an object keyed by attribute tag');
    const entries = Object.entries(values ?? {});
    if (entries.length > 256) throw new KJValidationError('BLOCKINSTANCEUPDATE supports at most 256 attribute values');
    if (patch == null && !entries.length) throw new KJValidationError('BLOCKINSTANCEUPDATE attributeValues must not be empty');
    const changedAttributes = [];
    if (entries.length) {
        const attached = (instance.payload.attributeIds ?? []).map((id)=>requiredEntity(document, id));
        if (attached.length) {
            const byTag = new Map();
            for (const attribute of attached){
                if (attribute.type !== 'ATTRIB' || attribute.payload.parentInsertId !== instance.id) throw new KJValidationError('BLOCKINSTANCEUPDATE found an invalid attached attribute relationship');
                const tag = String(attribute.payload.tag ?? '').trim().toUpperCase();
                if (!tag || byTag.has(tag)) throw new KJValidationError('BLOCKINSTANCEUPDATE requires unique non-empty native attribute tags');
                byTag.set(tag, attribute);
            }
            const seen = new Set();
            for (const [inputTag, value] of entries){
                const tag = inputTag.trim().toUpperCase();
                if (!tag || seen.has(tag)) throw new KJValidationError('BLOCKINSTANCEUPDATE attribute tags must be unique and non-empty');
                seen.add(tag);
                const attribute = byTag.get(tag);
                if (!attribute) throw new KJValidationError(`BLOCKINSTANCEUPDATE attribute tag does not exist: ${inputTag}`);
                if (value != null && ![
                    'string',
                    'number',
                    'boolean'
                ].includes(typeof value)) throw new KJValidationError(`BLOCKINSTANCEUPDATE attribute value must be scalar: ${inputTag}`);
            }
            for (const [inputTag, value] of entries){
                const attribute = byTag.get(inputTag.trim().toUpperCase());
                changedAttributes.push(transaction.updateObject(attribute.id, {
                    payload: {
                        text: String(value ?? '')
                    }
                }));
            }
        } else {
            const legacy = instance.payload.attributes;
            const next = legacy && typeof legacy === 'object' && !Array.isArray(legacy) ? clone(legacy) : {};
            for (const [tag, value] of entries){
                if (!tag.trim() || value != null && ![
                    'string',
                    'number',
                    'boolean'
                ].includes(typeof value)) throw new KJValidationError('BLOCKINSTANCEUPDATE legacy attribute values require non-empty tags and scalar values');
                next[tag] = String(value ?? '');
            }
            if (patch) patch.attributes = next;
            else return {
                instance: transaction.updateObject(instance.id, {
                    payload: {
                        attributes: next
                    }
                }),
                attributes: []
            };
        }
    }
    return {
        instance: patch ? transaction.updateObject(instance.id, {
            payload: patch
        }) : transaction.getObject(instance.id),
        attributes: changedAttributes
    };
}
function updateBlockDefinition({ document, transaction }, args) {
    const block = resolveTableRecord(document, 'blockRecords', args.blockRecordId);
    if (block.payload.isSpace === true) throw new KJValidationError('BLOCKDEFINITIONUPDATE cannot edit model or paper spaces');
    if (block.payload.importedPlaceholder === true) throw new KJValidationError('BLOCKDEFINITIONUPDATE requires a complete local block definition');
    const entity = requiredEntity(document, args.id);
    if (entity.ownerId !== block.id || !(block.payload.entityIds ?? []).includes(entity.id)) {
        throw new KJValidationError('BLOCKDEFINITIONUPDATE entity must be a direct member of the explicit block definition');
    }
    const patch = payloadPatch(args.patch, 'BLOCKDEFINITIONUPDATE');
    if (entity.type === 'INSERT' && Object.hasOwn(patch, 'attributes') && (entity.payload.attributeIds?.length || entity.payload.sequenceEndId)) {
        throw new KJValidationError('BLOCKDEFINITIONUPDATE cannot replace native attached attributes');
    }
    if (entity.type === 'INSERT' && (entity.payload.attributeIds?.length || entity.payload.sequenceEndId) && [
        'position',
        'rotation',
        'scale'
    ].some((field)=>Object.hasOwn(patch, field))) {
        const position = vec3(patch.position ?? entity.payload.position, 'INSERT position');
        const rotation = Number(patch.rotation ?? entity.payload.rotation ?? 0);
        if (!Number.isFinite(rotation)) throw new KJValidationError('INSERT rotation must be finite');
        const scale = (value, label)=>{
            const result = Array.isArray(value) ? vec3(value, label) : [
                Number(value ?? 1),
                Number(value ?? 1),
                Number(value ?? 1)
            ];
            if (!result.every((component)=>Number.isFinite(component) && Math.abs(component) > 1e-15)) throw new KJValidationError(`${label} must contain three finite non-zero values`);
            return result;
        };
        const previousPosition = vec3(entity.payload.position, 'current INSERT position'), previousScale = scale(entity.payload.scale, 'current INSERT scale'), nextScale = scale(patch.scale ?? entity.payload.scale, 'INSERT scale');
        const ratios = nextScale.map((component, index)=>component / previousScale[index]);
        if (ratios.some((ratio)=>ratio <= 0) || ratios.some((ratio)=>Math.abs(ratio - ratios[0]) > 1e-9 * Math.max(1, Math.abs(ratio), Math.abs(ratios[0])))) {
            throw new KJValidationError('Attributed nested INSERT scale changes must use one positive uniform factor');
        }
        const matrix = (point, factors, angle)=>{
            const cosine = Math.cos(angle), sine = Math.sin(angle);
            return [
                factors[0] * cosine,
                factors[0] * sine,
                -factors[1] * sine,
                factors[1] * cosine,
                point[0],
                point[1]
            ];
        };
        transaction.transformEntity(entity.id, multiply3(matrix(position, nextScale, rotation), invert3(matrix(previousPosition, previousScale, Number(entity.payload.rotation ?? 0)))));
        delete patch.position;
        delete patch.rotation;
        delete patch.scale;
        return {
            block,
            entity: Object.keys(patch).length ? transaction.updateObject(entity.id, {
                payload: patch
            }) : transaction.getObject(entity.id)
        };
    }
    return {
        block,
        entity: transaction.updateObject(entity.id, {
            payload: patch
        })
    };
}
function validateDrawingPropertiesPatch(document, patch) {
    const payload = patch?.payload;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;
    if (Object.hasOwn(payload, 'linetypeScale')) {
        const value = payload.linetypeScale;
        if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) throw new KJValidationError('linetypeScale must be positive and finite');
    }
    if (Object.hasOwn(payload, 'linetypeId') && payload.linetypeId != null) resolveTableRecord(document, 'linetypes', payload.linetypeId);
}
const KJ_NON_GEOMETRY_PROPERTY_FIELDS = new Set([
    'layerId',
    'color',
    'trueColor',
    'lineweight',
    'linetypeId',
    'linetypeName',
    'linetypeScale',
    'visible',
    'locked',
    'frozen',
    'plottable'
]);
function propertyPatchMayChangeGeometry(patch) {
    const payload = patch?.payload;
    return Boolean(payload && Object.keys(payload).some((field)=>!KJ_NON_GEOMETRY_PROPERTY_FIELDS.has(field)));
}
function resolveTableRecord(document, tableName, value) {
    const table = document?.getTable(tableName);
    const key = String(value ?? '').toUpperCase();
    const record = table?.records.find((item)=>item.id === String(value) || String(item.name).toUpperCase() === key);
    if (!record) throw new KJValidationError(`${tableName} record does not exist: ${value}`);
    return record;
}
function findTableRecord(document, tableName, value) {
    const key = String(value ?? '').toUpperCase();
    return document.getTable(tableName)?.records.find((item)=>item.id === String(value) || String(item.name).toUpperCase() === key) ?? null;
}
const KJ_LAYER_LINEWEIGHTS = new Set([
    -3,
    -2,
    -1,
    0,
    5,
    9,
    13,
    15,
    18,
    20,
    25,
    30,
    35,
    40,
    50,
    53,
    60,
    70,
    80,
    90,
    100,
    106,
    120,
    140,
    158,
    200,
    211
]);
const KJ_LAYER_PATCH_KEYS = new Set([
    'color',
    'trueColor',
    'linetypeId',
    'linetypeName',
    'lineweight',
    'visible',
    'frozen',
    'locked',
    'plottable'
]);
function normalizeLayerName(value) {
    const name = String(value ?? '').trim();
    if (!name) throw new KJValidationError('Layer name is required');
    if (name.length > 255 || /[\u0000-\u001f]/u.test(name) || [
        ...'<>/\\":;?*|=,'
    ].some((character)=>name.includes(character))) throw new KJValidationError(`Invalid layer name: ${name}`);
    return name;
}
function normalizeLayerPatch(document, value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new KJValidationError('Layer properties must be an object');
    const source = value, patch = {};
    for (const key of Object.keys(source))if (!KJ_LAYER_PATCH_KEYS.has(key)) throw new KJValidationError(`Unsupported layer property: ${key}`);
    if (Object.hasOwn(source, 'color')) {
        const color = Number(source.color);
        if (!Number.isInteger(color) || color < 1 || color > 255) throw new KJValidationError('Layer color must be an integer from 1 to 255');
        patch.color = color;
    }
    if (Object.hasOwn(source, 'trueColor')) {
        if (source.trueColor == null) patch.trueColor = null;
        else {
            const trueColor = Number(source.trueColor);
            if (!Number.isInteger(trueColor) || trueColor < 0 || trueColor > 0xffffff) throw new KJValidationError('Layer true color must be an integer from 0 to 16777215');
            patch.trueColor = trueColor;
        }
    }
    if (Object.hasOwn(source, 'linetypeId') || Object.hasOwn(source, 'linetypeName')) {
        const candidate = source.linetypeId ?? source.linetypeName;
        const linetype = resolveTableRecord(document, 'linetypes', candidate);
        patch.linetypeId = linetype.id;
        patch.linetypeName = linetype.name;
    }
    if (Object.hasOwn(source, 'lineweight')) {
        const lineweight = Number(source.lineweight);
        if (!Number.isInteger(lineweight) || !KJ_LAYER_LINEWEIGHTS.has(lineweight)) throw new KJValidationError(`Unsupported layer lineweight: ${source.lineweight}`);
        patch.lineweight = lineweight;
    }
    for (const key of [
        'visible',
        'frozen',
        'locked',
        'plottable'
    ]){
        if (Object.hasOwn(source, key)) {
            if (typeof source[key] !== 'boolean') throw new KJValidationError(`Layer ${key} must be boolean`);
            patch[key] = source[key];
        }
    }
    return patch;
}
function resolveLayout(document, value) {
    const key = String(value ?? '').toUpperCase();
    const layout = document.spaces.layoutIds.map((id)=>document.getObject(id)).find((record)=>record?.id === String(value) || String(record?.name).toUpperCase() === key);
    if (!layout) throw new KJValidationError(`Layout does not exist: ${value}`);
    return layout;
}
function boundedInteger(value, fallback, minimum, maximum, label) {
    const result = value == null ? fallback : Number(value);
    if (!Number.isInteger(result) || result < minimum || result > maximum) throw new KJValidationError(`${label} must be an integer from ${minimum} to ${maximum}`);
    return result;
}
function assertBlockGraph(transaction, rootBlockId, args) {
    const state = transaction._draft();
    const maximumDepth = boundedInteger(args.maxBlockDepth, 16, 1, 64, 'maxBlockDepth');
    const maximumEntities = boundedInteger(args.maxExpandedEntities, 8192, 1, 100000, 'maxExpandedEntities');
    let expandedEntities = 0;
    const visit = (blockId, path, depth)=>{
        if (depth > maximumDepth) throw new KJValidationError(`Block nesting exceeds maxBlockDepth ${maximumDepth}`);
        if (path.includes(blockId)) throw new KJValidationError(`Block nesting cycle detected: ${[
            ...path,
            blockId
        ].join(' -> ')}`);
        const block = state.objects[blockId];
        if (!block || block.kind !== 'block-record' || block.payload.isSpace === true) throw new KJValidationError(`Nested block definition does not exist: ${blockId}`);
        const nextPath = [
            ...path,
            blockId
        ];
        for (const id of block.payload.entityIds ?? []){
            const entity = state.objects[id];
            if (!entity || entity.kind !== 'entity' || entity.ownerId !== blockId || entity.erased) continue;
            if (++expandedEntities > maximumEntities) throw new KJValidationError(`Expanded block content exceeds maxExpandedEntities ${maximumEntities}`);
            if (entity.type === 'INSERT') visit(String(entity.payload.blockRecordId ?? ''), nextPath, depth + 1);
        }
    };
    visit(rootBlockId, [], 1);
}
function blockAttributeDefinitions(args) {
    const values = args.attributeDefinitions ?? [];
    if (!Array.isArray(values)) throw new KJValidationError('attributeDefinitions must be an array');
    if (values.length > 64) throw new KJValidationError('A block supports at most 64 attribute definitions');
    const tags = new Set();
    return values.map((source, index)=>{
        if (!source || typeof source !== 'object' || Array.isArray(source)) throw new KJValidationError(`attributeDefinitions[${index}] must be an object`);
        const tag = String(source.tag ?? '').trim();
        if (!/^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/.test(tag)) throw new KJValidationError(`Invalid block attribute tag: ${tag || '<empty>'}`);
        const key = tag.toUpperCase();
        if (tags.has(key)) throw new KJValidationError(`Duplicate block attribute tag: ${tag}`);
        tags.add(key);
        const prompt = String(source.prompt ?? tag);
        if (prompt.length > 256) throw new KJValidationError(`Block attribute prompt is too long: ${tag}`);
        const defaultValue = source.defaultValue;
        if (defaultValue != null && ![
            'string',
            'number',
            'boolean'
        ].includes(typeof defaultValue)) throw new KJValidationError(`Block attribute default must be scalar: ${tag}`);
        return {
            ...source,
            tag,
            prompt,
            defaultValue: defaultValue == null ? '' : defaultValue
        };
    });
}
function scalarAttributeValues(value) {
    if (value == null) return new Map();
    if (typeof value !== 'object' || Array.isArray(value)) throw new KJValidationError('attributeValues must be an object keyed by attribute tag');
    const result = new Map();
    for (const [inputTag, inputValue] of Object.entries(value)){
        const tag = inputTag.trim().toUpperCase();
        if (!tag || result.has(tag)) throw new KJValidationError('attributeValues tags must be unique and non-empty');
        if (inputValue != null && ![
            'string',
            'number',
            'boolean'
        ].includes(typeof inputValue)) throw new KJValidationError(`Block attribute value must be scalar: ${inputTag}`);
        result.set(tag, String(inputValue ?? ''));
    }
    if (result.size > 64) throw new KJValidationError('A block insertion supports at most 64 attribute values');
    return result;
}
function createNativeBlockInsert(transaction, blockRecordId, args) {
    const state = transaction._draft(), block = state.objects[blockRecordId];
    if (!block || block.kind !== 'block-record' || block.payload.isSpace === true) throw new KJValidationError(`Block definition does not exist: ${blockRecordId}`);
    const position = vec3(args.position ?? [
        0,
        0,
        0
    ], 'position');
    const scale = Array.isArray(args.scale) ? vec3(args.scale, 'scale') : [
        Number(args.scale ?? 1),
        Number(args.scale ?? 1),
        Number(args.scale ?? 1)
    ];
    if (!scale.every((value)=>Number.isFinite(value) && Math.abs(value) > 1e-15)) throw new KJValidationError('Block insert scale must contain three finite non-zero values');
    const rotation = Number(args.rotation ?? 0);
    if (!Number.isFinite(rotation)) throw new KJValidationError('Block insert rotation must be finite');
    const instance = transaction.createEntity('INSERT', {
        blockRecordId,
        position,
        scale,
        rotation,
        attributes: {},
        attributeIds: [],
        sequenceEndId: null,
        ...args.layerId == null ? {} : {
            layerId: args.layerId
        }
    }, {
        ownerId: args.ownerId
    });
    const definitions = (block.payload.entityIds ?? []).flatMap((id)=>{
        const entity = transaction.getObject(id);
        return entity?.kind === 'entity' && entity.type === 'ATTDEF' && !entity.erased ? [
            entity
        ] : [];
    });
    const byTag = new Map();
    for (const definition of definitions){
        const tag = String(definition.payload.tag ?? '').trim().toUpperCase();
        if (!tag || byTag.has(tag)) throw new KJValidationError('Block definition requires unique non-empty ATTDEF tags');
        byTag.set(tag, definition);
    }
    const values = scalarAttributeValues(args.attributeValues);
    for (const tag of values.keys())if (!byTag.has(tag)) throw new KJValidationError(`Block attribute tag does not exist: ${tag}`);
    if (!definitions.length) return {
        instance,
        attributes: []
    };
    const cosine = Math.cos(rotation), sine = Math.sin(rotation);
    const matrix = [
        scale[0] * cosine,
        scale[0] * sine,
        -scale[1] * sine,
        scale[1] * cosine,
        position[0],
        position[1]
    ];
    const attributes = definitions.map((definition)=>transaction.createEntity('ATTRIB', {
            ...transformEntityPayload('ATTDEF', definition.payload, matrix),
            text: values.get(String(definition.payload.tag).trim().toUpperCase()) ?? String(definition.payload.text ?? ''),
            parentInsertId: instance.id
        }, {
            ownerId: instance.ownerId
        }));
    const sequence = transaction.createObject({
        kind: 'custom',
        type: 'SEQEND',
        ownerId: instance.id,
        payload: {
            dxfOwnerMode: 'insert',
            ...instance.payload.layerId == null ? {} : {
                layerId: instance.payload.layerId
            }
        }
    });
    const updated = transaction.updateObject(instance.id, {
        payload: {
            attributeIds: attributes.map((attribute)=>attribute.id),
            sequenceEndId: sequence.id
        }
    });
    return {
        instance: updated,
        attributes
    };
}
function createBlockDefinition({ document, transaction }, args) {
    const name = String(args.name ?? '').trim();
    if (!name) throw new KJValidationError('Block name is required');
    if (document.getTable('blockRecords')?.records.some((record)=>String(record.name).toUpperCase() === name.toUpperCase())) throw new KJValidationError(`Block already exists: ${name}`);
    const entities = entityIds(args).map((id)=>requiredEntity(document, id));
    const ownerId = String(args.ownerId ?? entities[0].ownerId);
    if (entities.some((entity)=>entity.ownerId !== ownerId)) throw new KJValidationError('Block source entities must share one owner');
    const basePoint = vec2(args.basePoint ?? [
        0,
        0
    ]);
    const block = transaction.upsertTableRecord('blockRecords', {
        name,
        type: 'BLOCK_RECORD',
        payload: {
            entityIds: [],
            isSpace: false,
            basePoint: [
                0,
                0,
                0
            ],
            description: args.description ?? null
        }
    });
    const localMatrix = translation3(-basePoint[0], -basePoint[1]);
    const attributeDefinitions = blockAttributeDefinitions(args).map((definition)=>transaction.createEntity('ATTDEF', {
            position: definition.position ?? [
                0,
                0,
                0
            ],
            text: String(definition.defaultValue ?? ''),
            tag: definition.tag,
            prompt: String(definition.prompt ?? definition.tag),
            height: definition.height ?? 2.5,
            rotation: definition.rotation ?? 0,
            flags: definition.flags ?? 0,
            ...definition.layerId == null ? {} : {
                layerId: definition.layerId
            }
        }, {
            ownerId: block.id
        }));
    if (args.keepSource) {
        if (entities.some((entity)=>entity.type === 'INSERT' && (entity.payload.attributeIds?.length || entity.payload.sequenceEndId))) throw new KJValidationError('BLOCKCREATE keepSource does not support attributed INSERT sources');
        for (const entity of entities)transaction.createEntity(entity.type, transformEntityPayload(entity.type, withArcTips(entity), localMatrix), {
            ownerId: block.id,
            name: entity.name,
            extension: entity.extension,
            source: {
                blockSourceId: entity.id,
                blockSourceHandle: entity.handle
            }
        });
        assertBlockGraph(transaction, block.id, args);
        return {
            block: transaction.getObject(block.id),
            insert: null,
            attributeDefinitions,
            attributes: []
        };
    }
    for (const entity of entities){
        if (entity.payload.parentInsertId) throw new KJValidationError('BLOCKCREATE requires selecting the parent INSERT instead of an attached ATTRIB');
        if (entity.type === 'INSERT' && (entity.payload.attributeIds?.length || entity.payload.sequenceEndId)) transaction.transformEntity(entity.id, localMatrix);
        else transaction.updateObject(entity.id, {
            payload: transformEntityPayload(entity.type, entity.payload, localMatrix)
        });
        transaction.reparentObject(entity.id, block.id);
    }
    const created = createNativeBlockInsert(transaction, block.id, {
        ...args,
        ownerId,
        position: [
            basePoint[0],
            basePoint[1],
            Number(args.basePoint?.[2] ?? 0)
        ],
        scale: 1,
        rotation: 0
    });
    replaceEntityMemberships(transaction, entities.map((entity)=>entity.id), [
        created.instance.id
    ]);
    assertBlockGraph(transaction, block.id, args);
    const owner = transaction.getObject(ownerId);
    if (owner?.kind === 'block-record' && owner.payload.isSpace !== true) assertBlockGraph(transaction, owner.id, args);
    return {
        block: transaction.getObject(block.id),
        insert: created.instance,
        attributeDefinitions,
        attributes: created.attributes
    };
}
function createObjectGroup(document, transaction, args) {
    const name = String(args.name ?? '').trim();
    if (!name) throw new KJValidationError('Group name is required');
    const memberIds = entityIds(args).map((id)=>requiredEntity(document, id).id);
    const existing = document.listObjects({
        kind: 'group'
    }).find((group)=>String(group.name).toUpperCase() === name.toUpperCase());
    if (existing) throw new KJValidationError(`Group already exists: ${name}`);
    const group = transaction.createObject({
        kind: 'group',
        type: 'GROUP',
        ownerId: document.snapshot().namedObjectsDictionaryId,
        name,
        payload: {
            memberIds,
            selectable: args.selectable !== false,
            description: args.description ?? null
        }
    });
    transaction.addDictionaryEntry(document.snapshot().namedObjectsDictionaryId, `KJDRAW_GROUP:${name}`, group.id);
    return group;
}
function searchDocument(document, args = {}) {
    const query = String(args.query ?? '').trim().toLocaleLowerCase();
    if (!query) throw new KJValidationError('Search query is required');
    const kinds = args.kinds?.length ? new Set(args.kinds.map(String)) : null;
    const types = args.types?.length ? new Set(args.types.map((value)=>String(value).toUpperCase())) : null;
    const limit = Number(args.limit ?? 1000);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100000) throw new KJValidationError('Search limit must be an integer from 1 to 100000');
    const matches = [];
    for (const object of document.listObjects({
        includeErased: Boolean(args.includeErased)
    })){
        if (kinds && !kinds.has(object.kind)) continue;
        if (types && !types.has(object.type)) continue;
        const fields = {
            id: object.id,
            handle: object.handle,
            kind: object.kind,
            type: object.type,
            name: object.name ?? '',
            payload: JSON.stringify(object.payload ?? {}),
            xdata: JSON.stringify(object.extension?.xdata ?? {})
        };
        const matchedFields = Object.entries(fields).filter(([, value])=>String(value).toLocaleLowerCase().includes(query)).map(([name])=>name);
        if (matchedFields.length) matches.push(Object.freeze({
            id: object.id,
            handle: object.handle,
            kind: object.kind,
            type: object.type,
            name: object.name,
            matchedFields: Object.freeze(matchedFields)
        }));
        if (matches.length >= limit) break;
    }
    return Object.freeze({
        query,
        count: matches.length,
        truncated: matches.length === limit,
        matches: Object.freeze(matches)
    });
}
function compareDocuments(current, otherInput) {
    const source = otherInput;
    const snapshot = source?.snapshot?.() ?? source?.toJSON?.() ?? otherInput;
    if (!snapshot || typeof snapshot !== 'object' || !('objects' in snapshot) || !snapshot.objects || typeof snapshot.objects !== 'object') throw new KJValidationError('COMPARE requires another KJDocument or document state');
    const left = new Map(current.listObjects({
        includeErased: true
    }).map((object)=>[
            object.handle,
            object
        ]));
    const right = new Map(Object.values(snapshot.objects).map((object)=>{
        const comparableObject = object;
        return [
            String(comparableObject.handle).toUpperCase(),
            comparableObject
        ];
    }));
    const added = [];
    const removed = [];
    const changed = [];
    const unchanged = [];
    const comparable = (object)=>{
        const value = clone(object);
        delete value.id;
        delete value.source;
        return value;
    };
    for (const handle of [
        ...new Set([
            ...left.keys(),
            ...right.keys()
        ])
    ].sort((a, b)=>parseInt(a, 16) - parseInt(b, 16))){
        const before = left.get(handle), after = right.get(handle);
        if (!before) added.push({
            handle,
            type: after.type,
            afterId: after.id
        });
        else if (!after) removed.push({
            handle,
            type: before.type,
            beforeId: before.id
        });
        else if (stableHash(comparable(before)) !== stableHash(comparable(after))) changed.push({
            handle,
            beforeId: before.id,
            afterId: after.id,
            beforeType: before.type,
            afterType: after.type
        });
        else unchanged.push({
            handle,
            type: before.type,
            beforeId: before.id,
            afterId: after.id
        });
    }
    return deepFreeze({
        identical: !added.length && !removed.length && !changed.length,
        added,
        removed,
        changed,
        unchanged,
        counts: {
            added: added.length,
            removed: removed.length,
            changed: changed.length,
            unchanged: unchanged.length
        }
    });
}
function moveMatrix(args) {
    if (args.from != null || args.to != null) {
        const from = vec2(args.from ?? [
            0,
            0
        ]), to = vec2(args.to ?? [
            0,
            0
        ]);
        return translation3(to[0] - from[0], to[1] - from[1]);
    }
    const dx = Number(args.dx ?? 0), dy = Number(args.dy ?? 0);
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) throw new KJValidationError('Move displacement must be finite');
    return translation3(dx, dy);
}
function commandAngle(args) {
    if (args.angleDegrees != null && Number(args.angleDegrees) % 90 === 0) {
        return Number(args.angleDegrees) % 360 / 90 * (Math.PI / 2);
    }
    const value = args.angleDegrees == null ? Number(args.angle ?? 0) : Number(args.angleDegrees) * Math.PI / 180;
    if (!Number.isFinite(value)) throw new KJValidationError('Rotation angle must be finite');
    return value;
}
function transformExisting({ document, transaction }, args, matrix) {
    const selected = new Set(entityIds(args));
    const transformed = [
        ...selected
    ].filter((id)=>{
        const entity = requiredEntity(document, id);
        return !entity.payload.parentInsertId || !selected.has(entity.payload.parentInsertId);
    }).flatMap((id)=>transaction.transformEntity(id, matrix));
    checkCircleTransforms(transformed, (i)=>requiredEntity(document, transformed[i].id), matrix);
    refreshAssociativeDimensions(transaction, transformed.map((entity)=>entity.id));
    return transformed;
}
function requireSelectedAssociativeDimensions(document, selectedIds, command) {
    const selected = new Set(selectedIds);
    for (const dimension of document.listEntities({
        type: 'DIMENSION'
    })){
        if (!Array.isArray(dimension.payload.dimensionAssociations) || selected.has(dimension.id)) continue;
        const associations = normalizeDimensionAssociations(dimension.payload.dimensionAssociations);
        if (associations.some((association)=>selected.has(association.entityId))) {
            throw new KJValidationError(`${command} must include dimension ${dimension.id} when erasing one of its referenced sources`);
        }
    }
}
function copyEntities({ document, transaction }, args, matrix, command, placeMirror) {
    const requestedIds = entityIds(args);
    const leaderSelection = command === 'COPY' ? resolveOwnedLeaderPairSelection(document, requestedIds, command) : {
        ids: requestedIds,
        pairIds: new Set(),
        pairs: []
    };
    if (leaderSelection.pairIds.size) {
        if (args.payloadPatch && Object.keys(args.payloadPatch).length) throw new KJValidationError(`${command} cannot patch an owned LEADER annotation pair while copying it`);
        for (const pair of leaderSelection.pairs){
            const source = requiredEntity(document, pair.leaderId);
            if (args.ownerId != null && String(args.ownerId) !== source.ownerId) throw new KJValidationError(`${command} cannot move an owned LEADER annotation pair to another drawing space`);
        }
    }
    const selected = new Set(leaderSelection.ids);
    const sourceIds = [
        ...selected
    ].filter((id)=>{
        const entity = requiredEntity(document, id);
        return !entity.payload.parentInsertId || !selected.has(entity.payload.parentInsertId);
    });
    const resultIds = args.resultIds;
    if (resultIds != null) {
        if (command !== 'COPY' || !Array.isArray(resultIds) || resultIds.length !== sourceIds.length || resultIds.some((id)=>typeof id !== 'string' || !id) || new Set(resultIds).size !== resultIds.length) throw new KJValidationError('COPY resultIds must provide one unique preallocated ID per copied source');
        if (resultIds.some((id)=>document.getObject(id))) throw new KJValidationError('COPY resultIds must not already exist');
    }
    const copiedSourceIds = new Set(sourceIds);
    for (const id of sourceIds){
        const dimension = requiredEntity(document, id);
        if (dimension.type !== 'DIMENSION' || !Array.isArray(dimension.payload.dimensionAssociations)) continue;
        const missing = normalizeDimensionAssociations(dimension.payload.dimensionAssociations).find((association)=>!copiedSourceIds.has(association.entityId));
        if (missing) throw new KJValidationError(`${command} cannot copy associated dimension ${dimension.id} without source ${missing.entityId}`);
    }
    const copies = sourceIds.map((id, sourceIndex)=>{
        const entity = requiredEntity(document, id);
        if (entity.payload.parentInsertId) throw new KJValidationError('Copy attached attributes through their INSERT');
        const attributed = entity.type === 'INSERT' && Boolean(entity.payload.attributeIds?.length || entity.payload.sequenceEndId);
        if (attributed && resultIds != null) throw new KJValidationError('Preallocated COPY does not support attached attribute sequences');
        if (attributed && args.payloadPatch && Object.keys(args.payloadPatch).length) throw new KJValidationError('Attributed INSERT copy does not support payloadPatch');
        const children = attributed ? (entity.payload.attributeIds ?? []).map((childId)=>requiredEntity(document, childId)) : [];
        if (attributed) for (const source of [
            entity,
            ...children
        ]){
            const layer = source.payload.layerId ? document.getObject(source.payload.layerId) : null;
            if (layer && (layer.payload.locked === true || layer.payload.frozen === true || layer.payload.visible === false)) throw new KJValidationError('Copy requires writable layers for the INSERT and every attached attribute');
        }
        const transformed = transformEntityPayload(entity.type, withArcTips(entity), matrix);
        placeMirror?.(entity, transformed);
        const payload = {
            ...transformed,
            ...clone(args.payloadPatch ?? {}),
            ...attributed ? {
                attributeIds: [],
                sequenceEndId: null
            } : {}
        };
        if (entity.type === 'ARC' && args.payloadPatch) retireArcTips(transformed, payload);
        const copied = transaction.createEntity(entity.type, payload, {
            ...resultIds == null ? {} : {
                id: resultIds[sourceIndex]
            },
            ownerId: args.ownerId ?? entity.ownerId,
            name: entity.name,
            extension: entity.extension,
            source: {
                copiedFromId: entity.id,
                copiedFromHandle: entity.handle
            }
        });
        if (!attributed) return copied;
        const attributeIds = children.map((child)=>transaction.createEntity('ATTRIB', {
                ...transformEntityPayload('ATTRIB', child.payload, matrix),
                parentInsertId: copied.id
            }, {
                ownerId: copied.ownerId,
                name: child.name,
                extension: clone(child.extension),
                source: {
                    copiedFromId: child.id,
                    copiedFromHandle: child.handle
                }
            }).id);
        const end = entity.payload.sequenceEndId ? document.getObject(entity.payload.sequenceEndId) : null;
        if (!end) throw new KJValidationError('Attributed INSERT sequence end is missing');
        const sequence = transaction.createObject({
            kind: 'custom',
            type: 'SEQEND',
            ownerId: copied.id,
            payload: clone(end.payload),
            extension: clone(end.extension),
            source: {
                copiedFromId: end.id,
                copiedFromHandle: end.handle
            }
        });
        return transaction.updateObject(copied.id, {
            payload: {
                attributeIds,
                sequenceEndId: sequence.id
            }
        });
    });
    if (!args.payloadPatch && args.ownerId == null) checkCircleTransforms(copies, (i)=>requiredEntity(document, sourceIds[i]), matrix);
    const replacements = new Map(sourceIds.map((id, index)=>[
            id,
            copies[index].id
        ]));
    const retargeted = copies.map((copy, index)=>{
        const source = requiredEntity(document, sourceIds[index]);
        if (source.type === 'LEADER' && leaderSelection.pairIds.has(source.id)) {
            const annotationId = replacements.get(String(source.payload.annotationId));
            if (!annotationId) throw new KJValidationError(`${command} could not isolate the copied LEADER annotation pair`);
            return transaction.updateObject(copy.id, {
                payload: {
                    annotationId
                }
            });
        }
        if (source.type !== 'DIMENSION' || !Array.isArray(source.payload.dimensionAssociations)) return copy;
        const dimensionAssociations = normalizeDimensionAssociations(source.payload.dimensionAssociations).map((association)=>({
                ...association,
                entityId: replacements.get(association.entityId)
            }));
        return transaction.updateObject(copy.id, {
            payload: {
                dimensionAssociations
            }
        });
    });
    if (leaderSelection.pairIds.size) appendCopiedMemberships(transaction, new Map([
        ...replacements
    ].filter(([id])=>leaderSelection.pairIds.has(id))));
    refreshAssociativeDimensions(transaction, retargeted.filter((object)=>object.type !== 'DIMENSION').map((object)=>object.id));
    return retargeted.map((object)=>transaction.getObject(object.id));
}
function rejectAttachedReorganization(document, args, command) {
    for (const id of entityIds(args)){
        const entity = requiredEntity(document, id);
        if (entity.payload.parentInsertId || entity.type === 'INSERT' && (entity.payload.attributeIds?.length || entity.payload.sequenceEndId)) throw new KJValidationError(`${command} does not yet support attached attribute sequences`);
    }
}
function createDerived(transaction, source, type, payload, id) {
    return transaction.createEntity(type, payload, {
        ...id ? {
            id
        } : {},
        ownerId: source.ownerId,
        name: source.name,
        extension: source.extension,
        source: {
            derivedFromId: source.id,
            derivedFromHandle: source.handle
        }
    });
}
function replaceEntityMemberships(transaction, sourceIds, retainedIds) {
    const sources = new Set(sourceIds);
    for (const group of Object.values(transaction._draft().objects)){
        if (group.erased || group.kind !== 'group' || ![
            'GROUP',
            'SELECTION_SET'
        ].includes(group.type)) continue;
        const members = group.payload.memberIds;
        if (!Array.isArray(members) || !members.some((id)=>sources.has(id))) continue;
        const memberIds = [
            ...new Set(members.flatMap((id)=>sources.has(id) ? [
                    ...retainedIds
                ] : [
                    id
                ]))
        ];
        if (memberIds.length === members.length && memberIds.every((id, index)=>id === members[index])) continue;
        transaction.updateObject(group.id, {
            payload: {
                memberIds
            }
        });
    }
}
function replaceCopiedMemberships(transaction, replacements) {
    for (const group of Object.values(transaction._draft().objects)){
        if (group.erased || group.kind !== 'group' || ![
            'GROUP',
            'SELECTION_SET'
        ].includes(group.type)) continue;
        const members = group.payload.memberIds;
        if (!Array.isArray(members) || !members.some((id)=>replacements.has(id))) continue;
        const memberIds = [
            ...new Set(members.map((id)=>replacements.get(id) ?? id))
        ];
        transaction.updateObject(group.id, {
            payload: {
                memberIds
            }
        });
    }
}
function appendCopiedMemberships(transaction, replacements) {
    for (const group of Object.values(transaction._draft().objects)){
        if (group.erased || group.kind !== 'group' || ![
            'GROUP',
            'SELECTION_SET'
        ].includes(group.type)) continue;
        const members = group.payload.memberIds;
        if (!Array.isArray(members) || !members.some((id)=>replacements.has(id))) continue;
        const memberIds = [
            ...new Set(members.flatMap((id)=>replacements.has(id) ? [
                    id,
                    replacements.get(id)
                ] : [
                    id
                ]))
        ];
        transaction.updateObject(group.id, {
            payload: {
                memberIds
            }
        });
    }
}
function requiredBoundaries(document, ids, targetId) {
    if (!Array.isArray(ids) || !ids.length) throw new KJValidationError('Boundary entity ids are required');
    if (targetId && ids.includes(targetId)) throw new KJValidationError('The target cannot also be a cutting boundary');
    return ids.map((id)=>requiredEntity(document, id));
}
function editLinePair({ document, transaction }, args, operation) {
    const first = requiredEntity(document, args.firstId), second = requiredEntity(document, args.secondId);
    if (first.id === second.id) throw new KJValidationError('Line pair operation requires two different entities');
    const result = operation(first, second, args);
    const updatedFirst = transaction.updateObject(first.id, {
        payload: result.first
    });
    const updatedSecond = transaction.updateObject(second.id, {
        payload: result.second
    });
    let connector = null;
    if (result.connector.type !== 'LINE' || Math.hypot(result.connector.payload.end[0] - result.connector.payload.start[0], result.connector.payload.end[1] - result.connector.payload.start[1]) > 1e-12) {
        connector = createDerived(transaction, first, result.connector.type, {
            ...result.connector.payload,
            ...clone(args.connectorPayloadPatch ?? {})
        });
    }
    return {
        first: updatedFirst,
        second: updatedSecond,
        connector
    };
}
const MAX_ARRAY_ENTITY_CREATIONS = 100000;
function assertArrayCreationLimit(args, copyPositionCount) {
    const selectedEntityCount = entityIds(args).length;
    if (copyPositionCount > Math.floor(MAX_ARRAY_ENTITY_CREATIONS / selectedEntityCount)) {
        throw new KJValidationError(`Array exceeds the ${MAX_ARRAY_ENTITY_CREATIONS} created entity safety limit`);
    }
}
function rectangularArray(context, args) {
    rejectAttachedReorganization(context.document, args, 'ARRAYRECT');
    const rows = Number(args.rows ?? 1), columns = Number(args.columns ?? 1);
    const rowSpacing = Number(args.rowSpacing ?? 0), columnSpacing = Number(args.columnSpacing ?? 0);
    if (![
        rows,
        columns
    ].every(Number.isInteger) || rows < 1 || columns < 1) throw new KJValidationError('Array rows and columns must be positive integers');
    if (rows * columns > 100000) throw new KJValidationError('Array exceeds the 100000 instance safety limit');
    if (![
        rowSpacing,
        columnSpacing
    ].every(Number.isFinite)) throw new KJValidationError('Array spacing must be finite');
    const copyPositionCount = rows * columns - (args.includeSource !== false ? 1 : 0);
    assertArrayCreationLimit(args, copyPositionCount);
    const created = [];
    for(let row = 0; row < rows; row += 1){
        for(let column = 0; column < columns; column += 1){
            if (row === 0 && column === 0 && args.includeSource !== false) continue;
            created.push(...copyEntities(context, args, translation3(column * columnSpacing, row * rowSpacing), 'ARRAYRECT'));
        }
    }
    return created;
}
function polarArray(context, args) {
    rejectAttachedReorganization(context.document, args, 'ARRAYPOLAR');
    const count = Number(args.count ?? args.items);
    if (!Number.isInteger(count) || count < 2 || count > 100000) throw new KJValidationError('Polar array count must be an integer from 2 to 100000');
    const center = vec2(args.center);
    const fillAngle = args.angleDegrees == null ? Number(args.angle ?? Math.PI * 2) : Number(args.angleDegrees) * Math.PI / 180;
    if (!Number.isFinite(fillAngle) || Math.abs(fillAngle) <= 1e-15) throw new KJValidationError('Polar array fill angle must be finite and non-zero');
    assertArrayCreationLimit(args, count - 1);
    const fullCircle = Math.abs(Math.abs(fillAngle) - Math.PI * 2) <= 1e-10;
    const step = fillAngle / (fullCircle ? count : count - 1), created = [];
    for(let index = 1; index < count; index += 1){
        const rotation = rotationAround3(step * index, center);
        let matrix = rotation;
        if (args.rotateItems === false) {
            const basePoint = vec2(args.basePoint);
            const rotated = transformPoint3(rotation, basePoint);
            matrix = translation3(rotated[0] - basePoint[0], rotated[1] - basePoint[1]);
        }
        created.push(...copyEntities(context, args, matrix, 'ARRAYPOLAR'));
    }
    return created;
}
