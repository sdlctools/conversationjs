import { classifyUserRecord, isSubagentRecord, type RawRecord } from '@conversationjs/core';

/*
  Where each turn starts in a log: the byte offset of every prompt line of
  the main conversation, by the parser's own rules (classifyUserRecord). It
  turns `from: { turns: -1 }` into a seek, so a client can open a 13 MB
  running session at its last turn instead of downloading all of it.

  Cheap to build: only lines that look like user records without tool
  results are parsed. Built once per tailed log (on first use), then kept
  current from the tail's chunks.
*/

const USER = '"type":"user"';
const TOOL_RESULT = '"type":"tool_result"';

export class TurnIndex {
    /** Offsets of the lines where turns start, ascending. */
    private readonly offsets: number[] = [];

    /** Indexes whole lines of text that start at byte `start`. */
    add(text: string, start: number): void {
        let position = start;
        let sorted = true;
        for (const line of text.split('\n')) {
            const bytes = Buffer.byteLength(line);
            if (line.includes(USER) && !line.includes(TOOL_RESULT)) {
                try {
                    const record = JSON.parse(line) as RawRecord;
                    if (!isSubagentRecord(record) && classifyUserRecord(record).kind === 'prompt') {
                        if (this.offsets.length && this.offsets.at(-1)! >= position) sorted = false;
                        if (!this.offsets.includes(position)) this.offsets.push(position);
                    }
                } catch {
                    // not a whole record
                }
            }
            position += bytes + 1;
        }
        if (!sorted) this.offsets.sort((a, b) => a - b);
    }

    get turns(): number {
        return this.offsets.length;
    }

    /**
     * Where a history of `turns` starts: negative counts from the end
     * (`-1`: the last turn's prompt), positive from the start (`0`: the
     * first). Out of range: the log's start, or its end (`end`).
     */
    startOf(turns: number, end: number): number {
        if (turns < 0) return this.offsets[this.offsets.length + turns] ?? 0;
        return this.offsets[turns] ?? end;
    }

    /** How many turns start before `offset`. */
    before(offset: number): number {
        let count = 0;
        for (const start of this.offsets) {
            if (start >= offset) break;
            count += 1;
        }
        return count;
    }
}
