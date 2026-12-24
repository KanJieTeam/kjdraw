// Generated from agent-plate.ts by scripts/build-typescript.mjs. Do not edit directly.
import { applyPlateInTransaction, applyPlateOperation, readPlate } from './engineering.js';
import { auditDrawing, diffDrawings } from './drawing-review.js';
import { KJValidationError } from './errors.js';
import { deepFreeze } from './utils.js';
const command = 'PLATEEDIT';
const registered = new WeakMap();
const revision = {
    type: 'integer',
    minimum: 0,
    maximum: Number.MAX_SAFE_INTEGER
};
const id = {
    type: 'string',
    pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$'
};
const point = {
    type: 'number',
    minimum: -1e12,
    maximum: 1e12
};
const length = {
    type: 'number',
    exclusiveMinimum: 0,
    maximum: 1e12
};
const count = {
    type: 'integer',
    minimum: 1,
    maximum: 64
};
const hole = {
    type: 'integer',
    minimum: 1,
    maximum: 256
};
const fields = [
    'width',
    'height',
    'rows',
    'columns',
    'diameter'
];
const operations = {
    create: [
        ...fields,
        'margin',
        'origin'
    ],
    update: [
        ...fields,
        'margin'
    ],
    moveHole: [
        'hole',
        'x',
        'y'
    ],
    editRow: [
        'hole',
        'x',
        'y'
    ],
    setDiameter: [
        'holes',
        'diameter'
    ]
};
export const plateTools = deepFreeze([
    {
        name: 'cad_read_plate',
        effect: 'read',
        description: 'Read the specified mounting plate at the current revision, including numbered holes, native IDs, coordinates and quantities. A missing plate returns null. Read that exact ID before creating or changing it.',
        inputSchema: {
            type: 'object',
            properties: {
                expectedRevision: revision,
                id
            },
            required: [
                'expectedRevision',
                'id'
            ],
            additionalProperties: false
        }
    },
    {
        name: 'cad_propose_plate',
        effect: 'propose',
        description: 'After cad_read_plate for this ID and revision, preview one mounting plate operation in millimeters. create requires width, height, rows, columns and diameter with optional margin and origin [x,y]. update supplies only changed dimensions, counts, diameter or margin. moveHole and editRow require hole, x and y (absolute). setDiameter requires holes and diameter. Hole numbers start at 1. Maximum 256 holes. Only the host may approve.',
        inputSchema: {
            type: 'object',
            required: [
                'expectedRevision',
                'units',
                'operation'
            ],
            additionalProperties: false,
            properties: {
                expectedRevision: revision,
                units: {
                    type: 'string',
                    enum: [
                        'millimeter'
                    ]
                },
                operation: {
                    type: 'object',
                    required: [
                        'kind',
                        'id'
                    ],
                    additionalProperties: false,
                    properties: {
                        kind: {
                            type: 'string',
                            enum: Object.keys(operations)
                        },
                        id,
                        width: length,
                        height: length,
                        rows: count,
                        columns: count,
                        diameter: length,
                        margin: {
                            type: 'number',
                            minimum: 0,
                            maximum: 1e12
                        },
                        origin: {
                            type: 'array',
                            minItems: 2,
                            maxItems: 2,
                            items: point
                        },
                        hole,
                        x: point,
                        y: point,
                        holes: {
                            type: 'array',
                            minItems: 1,
                            maxItems: 256,
                            items: hole
                        }
                    }
                }
            }
        }
    }
]);
export function validatePlateInput(input) {
    for (const record of [
        input,
        input.operation
    ]){
        if (record && Object.values(Object.getOwnPropertyDescriptors(record)).some((property)=>!property.enumerable)) {
            throw new KJValidationError('Plate inputs require enumerable data properties');
        }
    }
    if (!input.operation) return;
    const op = input.operation;
    const allowed = operations[op.kind];
    const keys = Object.keys(op).filter((key)=>key !== 'kind' && key !== 'id');
    const required = op.kind === 'create' ? fields : op.kind === 'update' ? [] : allowed;
    if (!keys.length || keys.some((key)=>!allowed.includes(key)) || required.some((key)=>!keys.includes(key))) {
        throw new KJValidationError('Supply only the applicable fields for this plate operation');
    }
    if (op.kind === 'setDiameter' && new Set(op.holes).size !== op.holes.length) throw new KJValidationError('Hole numbers must be unique');
}
export function plateCommandFor(sdk) {
    const definition = registered.get(sdk);
    return definition && sdk.commands.resolve(command) === definition ? definition : undefined;
}
function review(before, after, plateId) {
    const previous = readPlate(before, plateId);
    const plate = readPlate(after, plateId);
    if (!plate || after.revision !== before.revision + 1 || !after.validate().valid) {
        throw new KJValidationError('Plate verification requires one valid document revision');
    }
    for (const item of plate.holes){
        const circle = after.getObject(item.entityId);
        const center = circle?.payload.center;
        if (circle?.type !== 'CIRCLE' || !Array.isArray(center) || center[0] !== item.x || center[1] !== item.y || circle.payload.radius !== item.diameter / 2) {
            throw new KJValidationError('Native circle differs from the plate hole schedule');
        }
    }
    const { added, modified, removed, unchanged } = diffDrawings(before, after);
    const managed = new Set([
        ...previous?.entityIds ?? [],
        ...plate.entityIds
    ]);
    const changed = new Set([
        ...added,
        ...modified,
        ...removed
    ]);
    if (!changed.size || [
        ...changed
    ].some((key)=>!managed.has(key))) {
        throw new KJValidationError('Expected a visible change confined to the selected plate');
    }
    const issues = auditDrawing(after, {
        spatial: false
    }).filter((issue)=>issue.entityIds.some((key)=>changed.has(key)));
    if (issues.some((issue)=>issue.severity === 'error')) throw new KJValidationError('Changed plate geometry failed the drawing audit');
    return {
        plate,
        changes: {
            added: [
                ...added
            ].sort(),
            modified: [
                ...modified
            ].sort(),
            removed: [
                ...removed
            ].sort(),
            unchangedCount: unchanged.length
        },
        verification: {
            checkedHoles: plate.holes.length,
            warningCount: issues.length,
            warnings: issues.slice(0, 16)
        }
    };
}
function project(document, ids) {
    return ids.map((key)=>{
        const entity = document.getObject(key);
        if (entity?.kind !== 'entity') throw new KJValidationError('Plate preview requires a live native entity');
        return {
            id: entity.id,
            type: entity.type,
            payload: entity.payload
        };
    });
}
export async function previewPlate(document, operation, expectedRevision) {
    const after = document.fork();
    await applyPlateOperation(after, operation, expectedRevision);
    if (document.revision !== expectedRevision) throw new KJValidationError('Drawing changed during plate preview');
    const evidence = review(document, after, operation.id);
    const { added, modified, removed } = evidence.changes;
    const preview = {
        documentId: document.id,
        revision: expectedRevision,
        command,
        before: project(document, [
            ...modified,
            ...removed
        ]),
        after: project(after, [
            ...modified,
            ...added
        ])
    };
    return {
        preview,
        evidence,
        args: {
            plateOperation: operation,
            expectedFingerprint: after.fingerprint()
        }
    };
}
export function verifyPlateApproval(before, after, args) {
    if (after.fingerprint() !== args.expectedFingerprint) throw new KJValidationError('Committed drawing differs from the reviewed plate. Inspect before retrying');
    return review(before, after, args.plateOperation.id);
}
export function registerPlateAgent(sdk) {
    const dispose = sdk.commands.register({
        id: command,
        title: 'Edit reviewed mounting plate',
        execute (context, args) {
            const envelope = context.commandEnvelope;
            const planId = envelope?.confirmation?.planId;
            const plan = planId && sdk.agentPlans.get(planId);
            const doc = context.document;
            if (!plan || plan.status !== 'consumed' || plan.executionEnvelopeId !== envelope?.id || plan.command !== command || plan.documentId !== doc.id || plan.expectedRevision !== doc.revision || context.expectedRevision !== plan.expectedRevision || sdk.documents.get(doc.id) !== doc || plateCommandFor(sdk) !== definition || context.expectedDefinition !== definition) {
                throw new KJValidationError('Mounting plates require a reviewed proposal in the registered session');
            }
            return applyPlateInTransaction(context.transaction, args.plateOperation);
        }
    }, {
        owner: 'kjdraw.mounting-plate'
    });
    const definition = sdk.commands.resolve(command);
    registered.set(sdk, definition);
    return ()=>{
        if (registered.get(sdk) === definition) registered.delete(sdk);
        return dispose();
    };
}
