'use strict';
require('dotenv').config();
const db = require('../lib/db');
require('../lib/enquiry-measurement').ensureSchema()
  .then(() => console.log('Enquiry measurement migration complete.'))
  .catch(() => { console.error('Enquiry measurement migration failed. Check database configuration and permissions.'); process.exitCode = 1; })
  .finally(() => db.end());
