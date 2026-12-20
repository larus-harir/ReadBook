import {randomBytes} from "node:crypto"
import fs from "node:fs"
const key=()=>randomBytes(32).toString("hex")
fs.writeFileSync(".dev.vars","READBOOK_KEYS='"+JSON.stringify({one:key(),two:key()})+"'\n",{flag:"wx",mode:0o600})
