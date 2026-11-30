#!/usr/bin/env node
const fs = require('fs');
const path = require('path');

const rawName = process.argv[2];
if (!rawName || !/^[a-z][a-z0-9-]*$/.test(rawName)) {
  console.error('Usage: npm run new-module -- <kebab-case-name>');
  process.exit(1);
}

const pascal = rawName
  .split('-')
  .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
  .join('');

const root = path.join(__dirname, '..');
const backendDir = path.join(root, 'src', 'main', 'modules', rawName);
const uiDir = path.join(root, 'src', 'renderer', 'modules', rawName);

fs.mkdirSync(backendDir, { recursive: true });
fs.mkdirSync(uiDir, { recursive: true });

fs.writeFileSync(
  path.join(backendDir, `${pascal}Module.ts`),
  `import type { IpcMain } from 'electron';
import type { AppModule } from '../../core/ModuleRegistry';
import type { Container } from '../../core/Container';

export class ${pascal}Module implements AppModule {
  id = '${rawName}';
  version = '1.0.0';

  init(container: Container): void {
    container.register('${rawName}Module', this);
  }

  registerIpc(ipcMain: IpcMain): void {
    ipcMain.handle('${rawName}:ping', () => ({ ok: true, module: '${rawName}' }));
  }
}
`,
  'utf8'
);

fs.writeFileSync(
  path.join(uiDir, `${pascal}Tab.tsx`),
  `import React from 'react';

export default function ${pascal}Tab() {
  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">${pascal}</h1>
          <div className="page-sub">Module mới được tạo từ scaffold</div>
        </div>
      </div>
      <div className="card">Sẵn sàng phát triển tính năng cho ${pascal}.</div>
    </div>
  );
}
`,
  'utf8'
);

console.log(`Created module "${rawName}":`);
console.log(`- src/main/modules/${rawName}/${pascal}Module.ts`);
console.log(`- src/renderer/modules/${rawName}/${pascal}Tab.tsx`);
