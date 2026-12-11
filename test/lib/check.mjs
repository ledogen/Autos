// The gate reporter (QUAL-40 TEST-08). New gates import it instead of re-typing their own; old gates convert
// when they are next edited, never in a sweep (owner, DEC-683).
//   import { check, done } from './lib/check.mjs'
//   check('the truck stops', v < 0.1, `v ${v.toFixed(2)} m/s`)   // detail is printed on a FAIL only
//   done()                                                        // prints the tally, exits 1 on any FAIL
let fails = 0

export function check (label, ok, detail = '') {
    console.log(`${ok ? '[ ok ]' : '[FAIL]'} ${label}${ok || !detail ? '' : '  ' + detail}`)
    if (!ok) fails++
    return ok
}

export function done () {
    console.log(fails ? `\n${fails} FAILED` : '\nall passed')
    process.exit(fails ? 1 : 0)
}
