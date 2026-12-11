// openhalal: explainable halal screening of food ingredient lists.
// The rules live in rules.json, shared with the Python package and the web demo.
// A product is only ever called halal when it carries a halal certification label.
'use strict';

const { createChecker } = require('./engine.js');

module.exports = createChecker(require('./rules.json'));
