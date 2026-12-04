import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * Modelo Claude do ecossistema ARCKHÉ AI — fonte única em ~/.config/ARCKHÉ/modelos.env
 * (doc: ~/projetos/wifi/MODELOS.md). Ordem: variável de ambiente → arquivo central → reserva.
 */
const ARQUIVO_CENTRAL = join(homedir(), '.config', 'ARCKHÉ', 'modelos.env');

function lerCentral(chave: string): string | undefined {
  if (process.env[chave]) return process.env[chave];
  try {
    const m = readFileSync(ARQUIVO_CENTRAL, 'utf-8').match(new RegExp(`^${chave}=(.*)$`, 'm'));
    return m?.[1].trim() || undefined;
  } catch {
    return undefined;
  }
}

export const CLAUDE_TOPO = lerCentral('ARCKHÉ AI_CLAUDE_TOPO') ?? 'claude-opus-5-5';
/** Nível EXECUTOR do central (modelo + esforço); cai no legado TOPO/ARCKHÉ AI_CLAUDE_EFFORT. */
export const CLAUDE_EXECUTOR = lerCentral('ARCKHÉ AI_CLAUDE_EXECUTOR') ?? CLAUDE_TOPO;
export const CLAUDE_EFFORT = lerCentral('ARCKHÉ AI_CLAUDE_EXECUTOR_EFFORT') ?? lerCentral('ARCKHÉ AI_CLAUDE_EFFORT') ?? 'low';
/** O Opus 5.5 exige CLI >= 2.1.280; `claude` solto no PATH pode cair no /usr/bin 2.1.63. */
export const CLAUDE_BIN = lerCentral('ARCKHÉ AI_CLAUDE_BIN') ?? 'claude';
