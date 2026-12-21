import * as prettier from 'prettier/standalone'
import * as babel from 'prettier/plugins/babel'
import * as estree from 'prettier/plugins/estree'
import * as typescript from 'prettier/plugins/typescript'
import * as html from 'prettier/plugins/html'
import * as postcss from 'prettier/plugins/postcss'
import type { Options } from 'prettier'
import repoOptions from '../../.prettierrc.json'

const REPO_PRETTIER_OPTIONS: Record<string, unknown> = { ...repoOptions }
delete REPO_PRETTIER_OPTIONS.$schema

export const DEFAULT_FORMAT_OPTIONS: Options = REPO_PRETTIER_OPTIONS as Options

export async function formatSource(
  source: string,
  parser: 'vue' | 'typescript' | 'json',
  options: Options = DEFAULT_FORMAT_OPTIONS
): Promise<string> {
  return prettier.format(source, {
    ...options,
    parser,
    plugins: [babel, estree, typescript, html, postcss]
  })
}
