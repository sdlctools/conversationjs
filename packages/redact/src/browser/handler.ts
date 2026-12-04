import { redactLog, type Finding, type RedactOptions, type RemovedCount, type RuleCount } from '../redactor';
import { SECRET_RULES } from '../rules';

/*
  What the redaction worker does, as a plain function: one log and its options in, the result out. The real Worker
  (worker.ts) wraps it; tests run it in-process. Options cross to the worker by structured clone, so the rules are
  named by id rather than passed as objects (a rule can hold a function).
*/

/** `RedactOptions` as they cross to a worker: rules by id, values to keep as an array. */
export interface WorkerRedactOptions extends Omit<RedactOptions, 'rules' | 'keep'> {
    /** Ids of `SECRET_RULES` to use (default: all). */
    rules?: readonly string[];
    keep?: readonly string[];
}

export interface RedactResult {
    log: string;
    summary: RuleCount[];
    removed: RemovedCount[];
    findings: Finding[];
}

export type RedactRequest = { log: string; options: WorkerRedactOptions };
export type RedactReply = { ok: true; result: RedactResult } | { ok: false; message: string };

export const handleRedact = ({ log, options }: RedactRequest): RedactReply => {
    try {
        const { rules, ...rest } = options;
        const chosen = rules === undefined ? undefined : SECRET_RULES.filter((rule) => rules.includes(rule.id));
        return { ok: true, result: redactLog(log, { ...rest, ...(chosen ? { rules: chosen } : {}) }) };
    } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
};
