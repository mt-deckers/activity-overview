"""Minimal stdlib FIT reader.

Only the messages we need are decoded (file_id, session); everything else is skipped
by its declared size, which is what makes a 2000-file export parse in ~1.5s. Written
by hand because the sandbox has no pip and `fitparse` is not worth a Docker image for
one message type.
"""
import struct, datetime

_SZ = {0:1,1:1,2:1,3:2,4:2,5:4,6:4,7:1,8:4,9:8,10:1,11:2,12:4,13:1,14:4,15:4,
       16:8,17:8,18:8,19:8,20:4}
_FMT = {0:'B',1:'b',2:'B',3:'h',4:'H',5:'i',6:'I',8:'f',9:'d',10:'B',11:'H',12:'I',
        13:'B',14:'i',15:'I',16:'q',17:'Q',18:'q',19:'Q',20:'I'}
_INVALID = {0:0xFF,1:0x7F,2:0xFF,3:0x7FFF,4:0xFFFF,5:0x7FFFFFFF,6:0xFFFFFFFF,
            10:0,11:0,12:0,13:0xFF,14:0x7FFFFFFF,15:0xFFFFFFFF,20:0xFFFFFFFF}
WANT = {0, 18}                      # file_id, session
EPOCH = datetime.datetime(1989,12,31, tzinfo=datetime.timezone.utc)
SPORT = {0:'generic',1:'running',2:'cycling',3:'transition',4:'fitness_equipment',
         5:'swimming',6:'basketball',7:'soccer',8:'tennis',9:'american_football',
         10:'training',11:'walking',12:'cross_country_skiing',13:'alpine_skiing',
         14:'snowboarding',15:'rowing',16:'mountaineering',17:'hiking',18:'multisport',
         19:'paddling',254:'all'}

def _ts(v):
    return EPOCH + datetime.timedelta(seconds=v) if isinstance(v,int) else None

def read(blob, name=''):
    """Yield (global_msg_num, {field_num: value}) for messages in WANT."""
    hl = blob[0]
    dsize = struct.unpack('<I', blob[4:8])[0]
    pos, end = hl, hl + dsize
    if end > len(blob):
        end = len(blob)
    defs = {}
    out = []
    while pos < end:
        rh = blob[pos]; pos += 1
        if rh & 0x80:                                   # compressed timestamp header
            lmt = (rh >> 5) & 0x3
            d = defs.get(lmt)
            if d is None: raise ValueError(f'{name}: data before definition')
            pos += d[3]
            continue
        if rh & 0x40:                                   # definition message
            lmt = rh & 0x0f
            pos += 1                                    # reserved
            arch = blob[pos]; pos += 1
            endi = '<' if arch == 0 else '>'
            gmn = struct.unpack(endi+'H', blob[pos:pos+2])[0]; pos += 2
            nf = blob[pos]; pos += 1
            fields, total = [], 0
            for _ in range(nf):
                fn, sz, bt = blob[pos], blob[pos+1], blob[pos+2]; pos += 3
                fields.append((fn, sz, bt & 0x1f)); total += sz
            if rh & 0x20:                               # developer fields
                ndf = blob[pos]; pos += 1
                for _ in range(ndf):
                    total += blob[pos+1]; pos += 3
            defs[lmt] = (gmn, endi, fields, total)
            continue
        lmt = rh & 0x0f                                 # data message
        d = defs.get(lmt)
        if d is None: raise ValueError(f'{name}: data before definition')
        gmn, endi, fields, total = d
        if gmn not in WANT:
            pos += total                                # skip wholesale - fast path
            continue
        rec = {}
        for fn, sz, t in fields:
            raw = blob[pos:pos+sz]; pos += sz
            if t == 7:
                rec[fn] = raw.split(b'\x00')[0].decode('utf-8','replace'); continue
            f = _FMT.get(t)
            if f is None or sz < _SZ[t]:
                rec[fn] = raw; continue
            n = sz // _SZ[t]
            vals = struct.unpack(endi + f*n, raw[:n*_SZ[t]])
            v = vals[0] if n == 1 else vals
            if n == 1 and _INVALID.get(t) == v:
                continue                                # invalid sentinel -> absent
            rec[fn] = v
        pos += total - sum(s for _, s, _ in fields)
        out.append((gmn, rec))
    return out

def sessions(blob, name=''):
    """Normalised session dicts: start (UTC dt), sport, sub_sport, dist_m, secs."""
    res = []
    for gmn, r in read(blob, name):
        if gmn != 18: continue
        res.append({
            'file': name,
            'start': _ts(r.get(2)),
            'sport': SPORT.get(r.get(5), f'unknown:{r.get(5)}'),
            'sport_id': r.get(5),
            'sub_sport': r.get(6),
            'dist_m': (r.get(9) or 0) / 100.0,
            'secs': (r.get(7) or 0) / 1000.0,
            'kcal': r.get(11),
            'pool_m': (r.get(44) or 0) / 100.0,   # as *configured* on the watch
        })
    return res
