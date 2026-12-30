// Looks for mistakes, not for style: every file here keeps the way it was written.
import js from '@eslint/js';
import globals from 'globals';

export default [
  {ignores: ['dist/', 'my-family/']},
  js.configs.recommended,
  {
    languageOptions: {ecmaVersion: 'latest', sourceType: 'module', globals: {...globals.browser}},
    rules: {
      eqeqeq: ['error', 'always', {null: 'ignore'}],
      'no-useless-escape': 'off',
      'no-regex-spaces': 'off',
      'no-useless-assignment': 'off',
      'no-control-regex': 'off', // unwanted characters are looked for on purpose
      'no-irregular-whitespace': 'off',
      'no-empty': ['error', {allowEmptyCatch: true}],
      'no-unused-vars': ['error', {args: 'none', caughtErrors: 'none', ignoreRestSiblings: true, varsIgnorePattern: '^_'}]
    }
  },
  {files: ['scripts/check-*.mjs'], languageOptions: {globals: {__app: 'readonly', __host: 'readonly', livingTreeHost: 'readonly', heard: 'readonly', __saved: 'readonly'}}}, // these are there inside the page
  {files: ['scripts/**', 'test/**', 'eslint.config.mjs', 'src/journeys/make-*.mjs'], languageOptions: {globals: {...globals.node}}}
];
