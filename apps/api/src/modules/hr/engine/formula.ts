/**
 * A small, safe expression language for salary formulas. No `eval`, no property access, no
 * loops: numbers, names (component codes and variables such as CTC, GROSS), + - * / %,
 * comparisons, `and`/`or`/`not`, parentheses and a fixed set of functions.
 *
 *   BASIC * 0.12
 *   min(BASIC + FDA, 15000) * 12%
 *   if(GROSS <= 21000, GROSS * 0.75%, 0)
 *
 * `12%` is shorthand for `0.12`. Values are plain numbers in whatever unit the caller passes
 * (the engine passes rupees). Pure: no imports outside this file.
 */

export class FormulaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FormulaError';
  }
}

type Node =
  | { t: 'num'; v: number }
  | { t: 'var'; name: string }
  | { t: 'un'; op: '-' | 'not'; arg: Node }
  | { t: 'bin'; op: string; l: Node; r: Node }
  | { t: 'call'; fn: string; args: Node[] };

type Token =
  | { k: 'num'; v: number }
  | { k: 'id'; v: string }
  | { k: 'op'; v: string }
  | { k: 'eof' };

const FUNCTIONS: Record<string, { min: number; max: number; fn: (...a: number[]) => number }> = {
  min: { min: 1, max: 20, fn: (...a) => Math.min(...a) },
  max: { min: 1, max: 20, fn: (...a) => Math.max(...a) },
  round: { min: 1, max: 1, fn: (a) => Math.round(a!) },
  floor: { min: 1, max: 1, fn: (a) => Math.floor(a!) },
  ceil: { min: 1, max: 1, fn: (a) => Math.ceil(a!) },
  abs: { min: 1, max: 1, fn: (a) => Math.abs(a!) },
  // if(cond, then, else) is special-cased so only the chosen branch matters for the result.
  if: { min: 3, max: 3, fn: (c, a, b) => (c ? a! : b!) },
};

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < src.length && /[0-9._]/.test(src[j]!)) j++;
      const text = src.slice(i, j).replace(/_/g, '');
      const v = Number(text);
      if (!Number.isFinite(v)) throw new FormulaError(`"${text}" is not a number`);
      i = j;
      // A trailing % turns 12% into 0.12. A % between two values is "modulo" and not supported.
      if (src[i] === '%') {
        out.push({ k: 'num', v: v / 100 });
        i++;
      } else out.push({ k: 'num', v });
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_]/.test(src[j]!)) j++;
      out.push({ k: 'id', v: src.slice(i, j) });
      i = j;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (['<=', '>=', '==', '!=', '&&', '||'].includes(two)) {
      out.push({ k: 'op', v: two });
      i += 2;
      continue;
    }
    if ('+-*/(),<>!'.includes(c)) {
      out.push({ k: 'op', v: c });
      i++;
      continue;
    }
    throw new FormulaError(`Unexpected "${c}" at position ${i + 1}`);
  }
  out.push({ k: 'eof' });
  return out;
}

const BINARY_PRECEDENCE: Record<string, number> = {
  or: 1,
  '||': 1,
  and: 2,
  '&&': 2,
  '==': 3,
  '!=': 3,
  '<': 4,
  '<=': 4,
  '>': 4,
  '>=': 4,
  '+': 5,
  '-': 5,
  '*': 6,
  '/': 6,
};

class Parser {
  private pos = 0;
  constructor(private readonly tokens: Token[]) {}

  private peek(): Token {
    return this.tokens[this.pos]!;
  }
  private next(): Token {
    return this.tokens[this.pos++]!;
  }
  private binaryOp(): string | null {
    const t = this.peek();
    if (t.k === 'op' && t.v in BINARY_PRECEDENCE) return t.v;
    if (t.k === 'id' && (t.v === 'and' || t.v === 'or')) return t.v;
    return null;
  }

  parse(): Node {
    const node = this.expr(0);
    if (this.peek().k !== 'eof') throw new FormulaError('Unexpected text after the formula');
    return node;
  }

  private expr(minPrec: number): Node {
    let left = this.unary();
    for (;;) {
      const op = this.binaryOp();
      if (!op) return left;
      const prec = BINARY_PRECEDENCE[op]!;
      if (prec <= minPrec) return left;
      this.next();
      left = { t: 'bin', op: op === '&&' ? 'and' : op === '||' ? 'or' : op, l: left, r: this.expr(prec) };
    }
  }

  private unary(): Node {
    const t = this.peek();
    if (t.k === 'op' && t.v === '-') {
      this.next();
      return { t: 'un', op: '-', arg: this.unary() };
    }
    if (t.k === 'op' && t.v === '+') {
      this.next();
      return this.unary();
    }
    if ((t.k === 'op' && t.v === '!') || (t.k === 'id' && t.v === 'not')) {
      this.next();
      return { t: 'un', op: 'not', arg: this.unary() };
    }
    return this.primary();
  }

  private primary(): Node {
    const t = this.next();
    if (t.k === 'num') return { t: 'num', v: t.v };
    if (t.k === 'op' && t.v === '(') {
      const inner = this.expr(0);
      this.expect(')');
      return inner;
    }
    if (t.k === 'id') {
      if (t.v === 'true') return { t: 'num', v: 1 };
      if (t.v === 'false') return { t: 'num', v: 0 };
      const nt = this.peek();
      if (nt.k === 'op' && nt.v === '(') {
        const fn = t.v.toLowerCase();
        const def = FUNCTIONS[fn];
        if (!def) throw new FormulaError(`Unknown function "${t.v}"`);
        this.next();
        const args: Node[] = [];
        const close = this.peek();
        if (!(close.k === 'op' && close.v === ')')) {
          for (;;) {
            args.push(this.expr(0));
            const sep = this.peek();
            if (sep.k === 'op' && sep.v === ',') {
              this.next();
              continue;
            }
            break;
          }
        }
        this.expect(')');
        if (args.length < def.min || args.length > def.max)
          throw new FormulaError(`${fn}() takes ${def.min === def.max ? def.min : `${def.min}–${def.max}`} values`);
        return { t: 'call', fn, args };
      }
      return { t: 'var', name: t.v };
    }
    if (t.k === 'eof') throw new FormulaError('The formula ends too early');
    throw new FormulaError(`Unexpected "${t.v}"`);
  }

  private expect(v: string): void {
    const t = this.next();
    if (!(t.k === 'op' && t.v === v)) throw new FormulaError(`Expected "${v}"`);
  }
}

export interface CompiledFormula {
  source: string;
  /** Every name the formula reads, i.e. its dependencies. */
  names: string[];
  evaluate(vars: Readonly<Record<string, number>>): number;
}

function collect(node: Node, into: Set<string>): void {
  switch (node.t) {
    case 'var':
      into.add(node.name);
      return;
    case 'un':
      collect(node.arg, into);
      return;
    case 'bin':
      collect(node.l, into);
      collect(node.r, into);
      return;
    case 'call':
      node.args.forEach((a) => collect(a, into));
      return;
    default:
      return;
  }
}

function run(node: Node, vars: Readonly<Record<string, number>>): number {
  switch (node.t) {
    case 'num':
      return node.v;
    case 'var': {
      const v = vars[node.name];
      if (v === undefined) throw new FormulaError(`Unknown name "${node.name}"`);
      return v;
    }
    case 'un':
      return node.op === '-' ? -run(node.arg, vars) : run(node.arg, vars) ? 0 : 1;
    case 'call':
      if (node.fn === 'if') return run(node.args[0]!, vars) ? run(node.args[1]!, vars) : run(node.args[2]!, vars);
      return FUNCTIONS[node.fn]!.fn(...node.args.map((a) => run(a, vars)));
    case 'bin': {
      if (node.op === 'and') return run(node.l, vars) && run(node.r, vars) ? 1 : 0;
      if (node.op === 'or') return run(node.l, vars) || run(node.r, vars) ? 1 : 0;
      const l = run(node.l, vars);
      const r = run(node.r, vars);
      switch (node.op) {
        case '+':
          return l + r;
        case '-':
          return l - r;
        case '*':
          return l * r;
        case '/':
          if (r === 0) throw new FormulaError('Division by zero');
          return l / r;
        case '<':
          return l < r ? 1 : 0;
        case '<=':
          return l <= r ? 1 : 0;
        case '>':
          return l > r ? 1 : 0;
        case '>=':
          return l >= r ? 1 : 0;
        case '==':
          return l === r ? 1 : 0;
        case '!=':
          return l !== r ? 1 : 0;
      }
      throw new FormulaError(`Unknown operator "${node.op}"`);
    }
  }
}

/** Parses once; throws `FormulaError` with a readable message on a bad formula. */
export function compileFormula(source: string): CompiledFormula {
  if (source.trim() === '') throw new FormulaError('The formula is empty');
  if (source.length > 500) throw new FormulaError('The formula is too long');
  const ast = new Parser(tokenize(source)).parse();
  const names = new Set<string>();
  collect(ast, names);
  return {
    source,
    names: [...names],
    evaluate: (vars) => {
      const v = run(ast, vars);
      if (!Number.isFinite(v)) throw new FormulaError('The formula does not give a number');
      return v;
    },
  };
}
