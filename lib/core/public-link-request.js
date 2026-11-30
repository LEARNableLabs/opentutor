import { lookup } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';
import { Readable } from 'node:stream';

const reserved = new BlockList();
for (const [network, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
]) reserved.addSubnet(network, bits);
for (const [network, bits] of [
  ['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20],
]) reserved.addSubnet(network, bits, 'ipv6');
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');

const publicAddress = ({ address, family }) => family === 4
  ? !reserved.check(address)
  : globalV6.check(address, 'ipv6') && !reserved.check(address, 'ipv6');

function publicLookup(hostname, _options, callback) {
  // #312: return the vetted address to the socket itself so a second DNS lookup cannot change it.
  lookup(`${hostname.replace(/\.$/, '')}.`, { all: true }, (error, results) => {
    if (error) return callback(error);
    const target = results.find(publicAddress);
    if (!target) return callback(new Error('Link has no public address'));
    callback(null, target.address, target.family);
  });
}

export async function requestPublicLink(input, { method, headers, signal }) {
  const url = new URL(input);
  // #312: generated URLs are untrusted. Only contact public HTTP(S) origins and never follow redirects.
  if (!['http:', 'https:'].includes(url.protocol) || url.port || url.username || url.password) {
    throw new Error('Unsupported link origin');
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  const family = isIP(hostname);
  if (family ? !publicAddress({ address: hostname, family }) : !hostname.includes('.') || /\.(localhost|local)$/i.test(hostname)) {
    throw new Error('Link has no public address');
  }
  const { request } = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = request(url, { method, headers, signal, lookup: publicLookup, autoSelectFamily: false, agent: false }, (res) => {
      const body = Readable.toWeb(res);
      resolve({
        status: res.statusCode,
        ok: res.statusCode >= 200 && res.statusCode < 300,
        body,
        text: () => new Response(body).text(),
      });
    });
    req.once('error', reject);
    req.end();
  });
}
