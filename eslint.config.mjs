import js from '@eslint/js';
import stylistic from '@stylistic/eslint-plugin';
import tseslint from 'typescript-eslint';

const EVAL_FILES = ['evals/**/*.{ts,mjs}', 'tests/eval-*.test.ts'];

export default tseslint.config(
  {
    ignores: [
      'evals/runs/**',
      'node_modules/**',
      '.next/**',
      '.next-frontend/**',
      'dist/**',
      'build/**',
      'coverage/**',
    ],
  },
  {
    files: EVAL_FILES,
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    plugins: {
      '@stylistic': stylistic,
    },
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        URL: 'readonly',
        console: 'readonly',
        process: 'readonly',
      },
    },
    rules: {
      // Structural & complexity guardrails against minified/golfed code
      curly: ['error', 'all'],
      eqeqeq: ['error', 'always'],
      'one-var': ['error', 'never'],
      'no-nested-ternary': 'error',
      'no-else-return': 'error',
      'prefer-const': 'error',
      'no-var': 'error',
      complexity: ['error', 10],
      'max-depth': ['error', 3],
      'max-params': ['error', 4],
      'max-lines-per-function': [
        'error',
        {
          max: 50,
          skipBlankLines: true,
          skipComments: true,
        },
      ],
      'id-length': [
        'error',
        {
          min: 2,
          exceptions: ['i', 'j', 'p', '_'],
        },
      ],

      // TypeScript hygiene
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports' },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
        },
      ],

      // Formatting & readability
      '@stylistic/indent': ['error', 2],
      '@stylistic/semi': ['error', 'always'],
      '@stylistic/quotes': ['error', 'single', { avoidEscape: true }],
      '@stylistic/comma-dangle': ['error', 'always-multiline'],
      '@stylistic/brace-style': ['error', '1tbs', { allowSingleLine: false }],
      '@stylistic/block-spacing': ['error', 'always'],
      '@stylistic/max-statements-per-line': ['error', { max: 1 }],
      '@stylistic/max-len': [
        'error',
        {
          code: 100,
          ignoreUrls: true,
          ignoreRegExpLiterals: true,
        },
      ],
      '@stylistic/list-style': [
        'error',
        {
          overrides: {
            '{}': {
              singleLine: {
                spacing: 'always',
                maxItems: 3,
              },
            },
            ImportDeclaration: {
              singleLine: {
                spacing: 'always',
              },
            },
          },
        },
      ],
      '@stylistic/padding-line-between-statements': [
        'error',
        { blankLine: 'always', prev: 'import', next: '*' },
        { blankLine: 'any', prev: 'import', next: 'import' },
        { blankLine: 'always', prev: 'function', next: 'function' },
      ],
    },
  },
  {
    files: ['tests/eval-*.test.ts'],
    rules: {
      'max-lines-per-function': [
        'error',
        {
          max: 120,
          skipBlankLines: true,
          skipComments: true,
        },
      ],
    },
  },
);
