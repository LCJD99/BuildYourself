import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const TS_COMPILER_OPTIONS = {
  module: ts.ModuleKind.ESNext,
  target: ts.ScriptTarget.ES2022,
};

export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (error) {
    const isExtensionlessRelative =
      error.code === 'ERR_MODULE_NOT_FOUND'
      && specifier.startsWith('.')
      && !/\.[a-z]+$/i.test(specifier);

    if (!isExtensionlessRelative) {
      throw error;
    }

    return nextResolve(`${specifier}.ts`, context);
  }
}

export async function load(url, context, nextLoad) {
  if (!url.endsWith('.ts')) {
    return nextLoad(url, context);
  }

  const source = await readFile(new URL(url), 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: TS_COMPILER_OPTIONS,
  });

  return {
    format: 'module',
    shortCircuit: true,
    source: transpiled.outputText,
  };
}
