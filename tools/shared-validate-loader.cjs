'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const sourcePath = path.join(__dirname, '..', 'shared-validate.js');
const context = vm.createContext({ window: {} });
vm.runInContext(fs.readFileSync(sourcePath, 'utf8'), context, { filename: sourcePath });

module.exports = context.window.BoothValidation;