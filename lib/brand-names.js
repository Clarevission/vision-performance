'use strict';
// Display marks without changing stable topic labels stored in enquiry records.
module.exports = value => String(value ?? '').replace(/\b(SafetyOS|Mires)(?!™)/g, '$1™');
