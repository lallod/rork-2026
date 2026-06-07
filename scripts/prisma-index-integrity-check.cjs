const fs = require("node:fs");
const path = require("node:path");

const root = process.cwd();
const schemaPath = path.join(root, "apps", "api", "prisma", "schema.prisma");
const apiSourceDir = path.join(root, "apps", "api", "src");

function readText(filePath) {
  return fs.readFileSync(filePath, "utf8");
}

function walkFiles(dir, predicate, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(fullPath, predicate, files);
    } else if (predicate(fullPath)) {
      files.push(fullPath);
    }
  }
  return files;
}

function collectHasFilterFields() {
  const fields = new Set();
  const files = walkFiles(apiSourceDir, (filePath) => /\.(ts|tsx|js|cjs|mjs)$/.test(filePath));
  const hasFilterPattern = /\b([A-Za-z][A-Za-z0-9_]*)\s*:\s*\{\s*has(?:Some|Every)?\s*:/g;

  for (const filePath of files) {
    const text = readText(filePath);
    for (const match of text.matchAll(hasFilterPattern)) {
      fields.add(match[1]);
    }
  }

  return fields;
}

function collectSchemaArrayFields(schemaText) {
  const fields = new Set();
  const fieldPattern = /^\s*([A-Za-z][A-Za-z0-9_]*)\s+[A-Za-z][A-Za-z0-9_]*\[\](?!\s*@relation)/gm;

  for (const match of schemaText.matchAll(fieldPattern)) {
    fields.add(match[1]);
  }

  return fields;
}

function hasGinIndex(schemaText, field) {
  const escapedField = field.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`@@index\\(\\s*\\[\\s*${escapedField}\\s*\\]\\s*,\\s*type:\\s*Gin\\s*\\)`);
  return pattern.test(schemaText);
}

function getModelBlock(schemaText, modelName) {
  const pattern = new RegExp(`model\\s+${modelName}\\s+\\{([\\s\\S]*?)\\n\\}`);
  return schemaText.match(pattern)?.[1] ?? "";
}

function collectModelBlocks(schemaText) {
  const models = new Map();
  const modelPattern = /^model\s+([A-Za-z][A-Za-z0-9_]*)\s+\{([\s\S]*?)\n\}/gm;

  for (const match of schemaText.matchAll(modelPattern)) {
    models.set(match[1], match[2]);
  }

  return models;
}

function fieldHasAttribute(modelBlock, fieldName, attributeName) {
  const escapedField = fieldName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const escapedAttribute = attributeName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`^\\s*${escapedField}\\s+[^\\n]*@${escapedAttribute}\\b`, "m");
  return pattern.test(modelBlock);
}

function collectRelationFieldSets(modelBlock) {
  const relationFieldSets = [];
  const relationPattern = /@relation\([^)]*fields:\s*\[([^\]]+)\]/g;

  for (const match of modelBlock.matchAll(relationPattern)) {
    const fields = match[1].split(",").map((field) => field.trim()).filter(Boolean);
    if (fields.length > 0) {
      relationFieldSets.push(fields);
    }
  }

  return relationFieldSets;
}

function collectLeadingConstraintFields(modelBlock) {
  const leadingFields = new Set();
  const blockConstraintPattern = /^\s*@@(?:index|unique)\(\s*\[\s*([A-Za-z][A-Za-z0-9_]*)/gm;

  for (const match of modelBlock.matchAll(blockConstraintPattern)) {
    leadingFields.add(match[1]);
  }

  return leadingFields;
}

function fieldHasLookupCoverage(modelBlock, fieldName) {
  if (fieldHasAttribute(modelBlock, fieldName, "id") || fieldHasAttribute(modelBlock, fieldName, "unique")) {
    return true;
  }

  return collectLeadingConstraintFields(modelBlock).has(fieldName);
}

const schemaText = readText(schemaPath);
const hasFilterFields = collectHasFilterFields();
const schemaArrayFields = collectSchemaArrayFields(schemaText);
const modelBlocks = collectModelBlocks(schemaText);
const failures = [];
const requiredGinIndexFields = new Set([
  "blockedProfileIds",
  "hiddenProfileIds",
  "subcategories",
  "tags",
]);
const pushDeviceModel = getModelBlock(schemaText, "PushDevice");

if (!pushDeviceModel) {
  failures.push("PushDevice model is missing from schema.prisma.");
} else if (!fieldHasAttribute(pushDeviceModel, "token", "unique")) {
  failures.push("PushDevice.token must be @unique so one Expo push token cannot belong to multiple users.");
}

for (const field of hasFilterFields) {
  if (!schemaArrayFields.has(field)) {
    failures.push(`Prisma field "${field}" is used with a scalar-list filter but is not a scalar array field in schema.prisma.`);
    continue;
  }

  if (!hasGinIndex(schemaText, field)) {
    failures.push(`Prisma array field "${field}" is used with a scalar-list filter but has no @@index([${field}], type: Gin).`);
  }
}

for (const field of requiredGinIndexFields) {
  if (schemaArrayFields.has(field) && !hasGinIndex(schemaText, field)) {
    failures.push(`Prisma array field "${field}" must keep @@index([${field}], type: Gin) coverage for marketplace/privacy filtering.`);
  }
}

for (const [modelName, modelBlock] of modelBlocks.entries()) {
  for (const relationFields of collectRelationFieldSets(modelBlock)) {
    for (const field of relationFields) {
      if (!fieldHasLookupCoverage(modelBlock, field)) {
        failures.push(`${modelName}.${field} is a relation field but has no leading @@index/@@unique, @unique, or @id coverage.`);
      }
    }
  }
}

if (failures.length > 0) {
  console.error("Prisma index integrity check failed:");
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

console.log(`Prisma index integrity check passed (${hasFilterFields.size} scalar-list filter fields and ${modelBlocks.size} models covered).`);
