import { copyFileSync, cpSync, mkdirSync } from "node:fs";

// Serve PDF.js as a separate native worker without the dev server's window overlay.
mkdirSync("public/pdfjs", { recursive: true });
copyFileSync("node_modules/pdfjs-dist/build/pdf.worker.min.mjs", "public/pdfjs/reader-worker.js");
copyFileSync("node_modules/pdfjs-dist/LICENSE", "public/pdfjs/LICENSE.txt");
cpSync("node_modules/pdfjs-dist/cmaps", "public/pdfjs/cmaps", { recursive: true });
