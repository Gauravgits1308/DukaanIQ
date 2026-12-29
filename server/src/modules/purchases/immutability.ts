const UPDATE_OPERATORS = [
  '$set',
  '$setOnInsert',
  '$unset',
  '$inc',
  '$mul',
  '$min',
  '$max',
  '$rename',
  '$push',
  '$pop',
  '$pull',
  '$pullAll',
  '$addToSet',
  '$bit',
  '$currentDate',
] as const;

function matchesImmutablePath(path: string, immutableFields: readonly string[]): string | null {
  const root = path.split('.')[0] ?? path;
  for (const field of immutableFields) {
    if (path === field || root === field || path.startsWith(`${field}.`)) {
      return field;
    }
  }
  return null;
}

function findImmutableViolationInObject(
  obj: Record<string, unknown>,
  immutableFields: readonly string[],
): string | null {
  for (const key of Object.keys(obj)) {
    if (key.startsWith('$')) continue;
    const hit = matchesImmutablePath(key, immutableFields);
    if (hit) return hit;
  }
  for (const op of UPDATE_OPERATORS) {
    const sub = obj[op];
    if (sub && typeof sub === 'object' && !Array.isArray(sub)) {
      const subObj = sub as Record<string, unknown>;
      for (const key of Object.keys(subObj)) {
        const hit = matchesImmutablePath(key, immutableFields);
        if (hit) return hit;
        if (op === '$rename' && typeof subObj[key] === 'string') {
          const targetHit = matchesImmutablePath(subObj[key] as string, immutableFields);
          if (targetHit) return targetHit;
        }
      }
    }
  }
  return null;
}

/**
 * Detects attempts to modify immutable fields across:
 * - top-level replacement fields
 * - dot-notation nested updates (e.g. `items.0.unitCostMinor`, `items.$[].qtyMilli`)
 * - all MongoDB update operators (`$set`, `$inc`, `$unset`, `$rename`, `$push`, etc.)
 * - aggregation-pipeline updates (`[{ $set: ... }]`, `$addFields`, `$unset`, `$project`, `$replaceRoot`, `$replaceWith`)
 */
export function findImmutableFieldViolation(
  update: unknown,
  immutableFields: readonly string[],
): string | null {
  if (!update) return null;

  if (Array.isArray(update)) {
    for (const stage of update) {
      if (!stage || typeof stage !== 'object') continue;
      const stageObj = stage as Record<string, unknown>;
      if ('$replaceRoot' in stageObj || '$replaceWith' in stageObj || '$project' in stageObj) {
        return 'document';
      }
      for (const stageOp of ['$set', '$addFields', '$unset'] as const) {
        const payload = stageObj[stageOp];
        if (!payload) continue;
        if (typeof payload === 'string') {
          const hit = matchesImmutablePath(payload, immutableFields);
          if (hit) return hit;
        } else if (Array.isArray(payload)) {
          for (const item of payload) {
            if (typeof item === 'string') {
              const hit = matchesImmutablePath(item, immutableFields);
              if (hit) return hit;
            }
          }
        } else if (typeof payload === 'object') {
          const hit = findImmutableViolationInObject(
            payload as Record<string, unknown>,
            immutableFields,
          );
          if (hit) return hit;
        }
      }
    }
    return null;
  }

  if (typeof update === 'object') {
    return findImmutableViolationInObject(update as Record<string, unknown>, immutableFields);
  }
  return null;
}

/**
 * Inspects a Mongoose/MongoDB `bulkWrite` operations array and returns a descriptive
 * error message if any operation attempts to replace, delete, or mutate immutable fields.
 */
export function findBulkWriteViolation(
  ops: unknown,
  options: {
    entityLabel: string;
    immutableFields?: readonly string[];
    blockAllMutations?: boolean;
    blockDeletes?: boolean;
  },
): string | null {
  if (!Array.isArray(ops)) return null;
  for (const op of ops) {
    if (!op || typeof op !== 'object') continue;
    const entry = op as Record<string, unknown>;
    if (options.blockAllMutations) {
      if (
        'updateOne' in entry ||
        'updateMany' in entry ||
        'replaceOne' in entry ||
        'deleteOne' in entry ||
        'deleteMany' in entry
      ) {
        return `${options.entityLabel} records are immutable; bulkWrite mutation is forbidden.`;
      }
      continue;
    }
    if ('replaceOne' in entry) {
      return `${options.entityLabel} records cannot be replaced via bulkWrite.`;
    }
    if (options.blockDeletes && ('deleteOne' in entry || 'deleteMany' in entry)) {
      return `${options.entityLabel} records cannot be deleted via bulkWrite.`;
    }
    if (options.immutableFields && options.immutableFields.length > 0) {
      for (const updateOp of ['updateOne', 'updateMany'] as const) {
        const spec = entry[updateOp] as Record<string, unknown> | undefined;
        if (!spec) continue;
        const hit = findImmutableFieldViolation(spec.update, options.immutableFields);
        if (hit) {
          return `${options.entityLabel} field "${hit}" is immutable and cannot be modified via bulkWrite.`;
        }
      }
    }
  }
  return null;
}
