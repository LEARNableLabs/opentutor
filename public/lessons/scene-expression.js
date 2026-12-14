const FUNCTIONS = new Map([
  ['sin', Math.sin], ['cos', Math.cos], ['tan', Math.tan], ['exp', Math.exp],
  ['log', Math.log], ['sqrt', Math.sqrt], ['abs', Math.abs],
]);

export const MAX_EXPRESSION_LENGTH = 160;

// #287: The server and player recognize the same closed grammar. Each node
// evaluates only a numeric operation on x and t.
export function compileCurve(source) {
  if (typeof source !== 'string' || source.length > MAX_EXPRESSION_LENGTH) return null;
  const tokens = source.match(/[a-zA-Z]+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|\S/gu) ?? [];
  let i = 0;

  function take(token) {
    if (tokens[i] !== token) return false;
    i++;
    return true;
  }

  function require(token) {
    if (!take(token)) throw new SyntaxError('Invalid curve expression');
  }

  function primary() {
    if (take('(')) {
      const value = sum();
      require(')');
      return value;
    }
    const token = tokens[i++];
    if (token === 'x') return (x) => x;
    if (token === 't') return (_x, t) => t;
    const fn = FUNCTIONS.get(token);
    if (fn) {
      require('(');
      const argument = sum();
      require(')');
      return (x, t) => fn(argument(x, t));
    }
    if (token && /^[\d.]/u.test(token) && Number.isFinite(Number(token))) {
      const value = Number(token);
      return () => value;
    }
    throw new SyntaxError('Invalid curve expression');
  }

  function unary() {
    if (take('+')) return unary();
    if (take('-')) {
      const value = unary();
      return (x, t) => -value(x, t);
    }
    const base = primary();
    if (!take('^')) return base;
    const exponent = unary();
    return (x, t) => base(x, t) ** exponent(x, t);
  }

  function product() {
    let value = unary();
    while (tokens[i] === '*' || tokens[i] === '/') {
      const op = tokens[i++];
      const left = value;
      const right = unary();
      value = op === '*' ? (x, t) => left(x, t) * right(x, t) : (x, t) => left(x, t) / right(x, t);
    }
    return value;
  }

  function sum() {
    let value = product();
    while (tokens[i] === '+' || tokens[i] === '-') {
      const op = tokens[i++];
      const left = value;
      const right = product();
      value = op === '+' ? (x, t) => left(x, t) + right(x, t) : (x, t) => left(x, t) - right(x, t);
    }
    return value;
  }

  try {
    const value = sum();
    return i === tokens.length ? value : null;
  } catch {
    return null;
  }
}
