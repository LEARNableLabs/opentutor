const FUNCTIONS = new Map([
  ['sin', Math.sin], ['cos', Math.cos], ['tan', Math.tan], ['exp', Math.exp],
  ['log', Math.log], ['sqrt', Math.sqrt], ['abs', Math.abs],
]);

export const RESERVED_NAMES = new Set(['x', 't', ...FUNCTIONS.keys()]);
export const MAX_EXPRESSION_LENGTH = 160;

// #287, #699: The server and player recognize the same closed grammar. Each node
// evaluates only a numeric operation on x, t, and declared scene parameters.
export function compileCurve(source, paramNames = []) {
  if (typeof source !== 'string' || source.length > MAX_EXPRESSION_LENGTH) return null;
  const allowedParams = new Set(Array.isArray(paramNames) ? paramNames : []);
  const tokens = source.match(/[a-zA-Z_][a-zA-Z0-9_]*|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|\S/gu) ?? [];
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
    if (allowedParams.has(token)) {
      return (_x, _t, params) => {
        const value = params?.[token];
        return typeof value === 'number' && Number.isFinite(value) ? value : NaN;
      };
    }
    const fn = FUNCTIONS.get(token);
    if (fn) {
      require('(');
      const argument = sum();
      require(')');
      return (x, t, params) => fn(argument(x, t, params));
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
      return (x, t, params) => -value(x, t, params);
    }
    const base = primary();
    if (!take('^')) return base;
    const exponent = unary();
    return (x, t, params) => base(x, t, params) ** exponent(x, t, params);
  }

  function product() {
    let value = unary();
    while (tokens[i] === '*' || tokens[i] === '/') {
      const op = tokens[i++];
      const left = value;
      const right = unary();
      value = op === '*'
        ? (x, t, params) => left(x, t, params) * right(x, t, params)
        : (x, t, params) => left(x, t, params) / right(x, t, params);
    }
    return value;
  }

  function sum() {
    let value = product();
    while (tokens[i] === '+' || tokens[i] === '-') {
      const op = tokens[i++];
      const left = value;
      const right = product();
      value = op === '+'
        ? (x, t, params) => left(x, t, params) + right(x, t, params)
        : (x, t, params) => left(x, t, params) - right(x, t, params);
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
