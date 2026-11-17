const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const ts = require('typescript');

// Validation must never replace the accepted inventory, even when interrupted.
function createInMemoryInventory({ root, sourceFs = fs, log = console.log }) {
  const outputDir = path.join(root, 'docs', 'i18n');
  const script = path.join(root, 'scripts', 'i18n-source-inventory.cjs');
  let outputs = new Map();
  function outputName(file) {
    const absolute = path.resolve(file);
    if (path.dirname(absolute) !== outputDir) throw new Error('Inventory write outside output directory');
    return path.basename(absolute);
  }
  function isOutput(file) {
    return path.dirname(path.resolve(file)) === outputDir;
  }
  return {
    run() {
      const candidate = new Map(outputs);
      const memoryFs = {
        existsSync(file) {
          return isOutput(file) ? candidate.has(outputName(file)) : sourceFs.existsSync(file);
        },
        readFileSync(file, encoding) {
          if (!isOutput(file)) return sourceFs.readFileSync(file, encoding);
          const value = candidate.get(outputName(file));
          if (value === undefined) throw new Error('Missing in-memory inventory output');
          return encoding ? value : Buffer.from(value);
        },
        readdirSync: (...args) => sourceFs.readdirSync(...args),
        mkdirSync(dir) {
          if (path.resolve(dir) !== outputDir) throw new Error('Inventory mkdir outside output directory');
        },
        writeFileSync(file, content, encoding) {
          if (encoding !== 'utf8' || typeof content !== 'string') throw new Error('Unexpected inventory encoding');
          candidate.set(outputName(file), content);
        },
      };
      const imports = { 'node:fs': memoryFs, 'node:path': path, 'node:crypto': crypto, typescript: ts };
      vm.runInNewContext(fs.readFileSync(script, 'utf8'), {
        __dirname: path.dirname(script),
        console: { log },
        require(name) {
          if (!Object.hasOwn(imports, name)) throw new Error(`Unexpected inventory import: ${name}`);
          return imports[name];
        },
      }, { filename: script });
      outputs = candidate;
    },
    names: () => [...outputs.keys()].sort(),
    read(name) {
      if (!outputs.has(name)) throw new Error(`Missing inventory output: ${name}`);
      return outputs.get(name);
    },
  };
}

function changedInventoryFiles(inventory, directory, readFs = fs) {
  return inventory.names().filter(name => name.endsWith('.csv')).filter(name => {
    const file = path.join(directory, name);
    return !readFs.existsSync(file)
      || readFs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') !== inventory.read(name).replace(/\r\n/g, '\n');
  });
}

// Pin current generated results separately from historical translation/export inputs.
function acceptedInventoryChanges(inventory, directory, acceptance, readFs = fs) {
  const changed = changedInventoryFiles(inventory, directory, readFs);
  if (!changed.length) return [];
  const digest = value => crypto.createHash('sha256').update(value.replace(/\r\n/g, '\n')).digest('hex');
  const names = inventory.names().filter(name => name.endsWith('.csv'));
  if (acceptance?.schemaVersion !== 1 || !Array.isArray(acceptance.files)
    || acceptance.files.length !== names.length || new Set(acceptance.files.map(row => row.name)).size !== names.length) return changed;
  for (const name of names) {
    const entry = acceptance.files.find(row => row.name === name), file = path.join(directory, name);
    if (!entry || !readFs.existsSync(file) || entry.historicalSha256 !== digest(readFs.readFileSync(file, 'utf8'))
      || entry.currentSha256 !== digest(inventory.read(name))) return changed;
  }
  return [];
}

module.exports = { createInMemoryInventory, changedInventoryFiles, acceptedInventoryChanges };
