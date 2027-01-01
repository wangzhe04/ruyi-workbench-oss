'use strict';

// What a folder is called among others (4.0): its last name, and where two would look the same also the folder each of them is in: "客户甲\报价", "客户乙\报价".
// paths: the folders that are shown beside it. The same folder twice is no double.
import { workspaceKey } from './util.js';

const partsOf = path => String(path).split(/[\\/]+/).filter(Boolean);
const endOf = (path, n) => partsOf(path).slice(-n).join(/\\/.test(path) ? '\\' : '/');

export function folderName(path, paths = []) {
  const others = [...new Map(paths.filter(Boolean).map(one => [workspaceKey(one), String(one)])).entries()].filter(([key]) => key !== workspaceKey(path)).map(([, one]) => one);
  for (let n = 1; n <= 3; n++) if (!others.some(one => endOf(one, n).toLowerCase() === endOf(path, n).toLowerCase())) return endOf(path, n) || String(path);
  return String(path);
}
