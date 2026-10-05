import fs from 'node:fs';
const file='functions/lib/infiltration-award.js';
const original=fs.readFileSync(file,'utf8');
const before='      missions[id] = { ...missions[id], ...state, status: missions[id].status };';
if(original.split(before).length!==2)throw new Error('Expected exactly one preservation anchor');
fs.writeFileSync(file,original.replace(before,`      // Historical terminal records are not new mission templates. Preserve
      // their exact fields rather than filling absent progress with defaults.
      missions[id] = ["COMPLETE", "FAILED", "ABANDONED", "DISABLED"].includes(state.status)
        ? { ...state }
        : { ...missions[id], ...state, status: missions[id].status };`));
console.log('INFILTRATION_HISTORY_PRESERVED: unrelated terminal missions retain their exact recorded fields');
