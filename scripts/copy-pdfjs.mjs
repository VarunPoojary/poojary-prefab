import fs from "node:fs";

/*
 * PDF.js loads these in the browser when a PDF needs them: fonts and character maps that CAD exports often leave out
 * of the file, and decoders for scanned pages. Runs after "npm install" and before a build; public/pdfjs is not in git.
 */
const from = "node_modules/pdfjs-dist";
const to = "public/pdfjs";
fs.rmSync(to, { recursive: true, force: true });
for (const folder of ["cmaps", "standard_fonts", "wasm", "iccs"]) fs.cpSync(`${from}/${folder}`, `${to}/${folder}`, { recursive: true });
