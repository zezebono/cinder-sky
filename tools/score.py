"""Morning Across the Blue
An original looping score for the 30-second Cinder Sky study.
All oscillators, percussion, room responses and note events are synthesized here.
Run with python3 tools/score.py. Also requires ffmpeg.
"""
import math
from pathlib import Path
import re
import subprocess

import numpy as np
import scipy.signal as sig
from scipy.ndimage import maximum_filter1d
import soundfile as sf

ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / '.tools/score'
WORK.mkdir(exist_ok=True, parents=True)
AUDIO = ROOT / 'presentation/audio'
AUDIO.mkdir(exist_ok=True, parents=True)
SR = 48000
B = 60 / 144
N = SR * 30
TAU = math.tau
seed = np.random.default_rng(1948038)
rand = seed.uniform
bus = {name:np.zeros((N, 2), np.float32)
       for name in ['air','bow','horn','bell','bass','spicc','motor','drum','top','spark','sub','metal']}
def note(p):
    return 440*2**((p-69)/12)

def grid(sec):
    return np.arange(round(sec*SR), dtype=np.float32)/SR

def noise(t):
    return seed.standard_normal(len(t), dtype=np.float32)

def filt(y, lo=0, hi=0):
    if lo and hi:
        return sig.sosfilt(sig.butter(2,[lo,hi],btype='bandpass',fs=SR,output='sos'),y,axis=0).astype(np.float32)
    return sig.sosfilt(sig.butter(2,lo or hi,btype='highpass' if lo else 'lowpass',fs=SR,output='sos'),y,axis=0).astype(np.float32)

def unit(y):
    return y/np.sqrt(np.mean(y**2)+1.e-10)

def env(t, a, l, r):
    return np.sin(np.clip(t/a,0,1)*1.5708)**1.3 * np.clip(1-(t-l)/r,0,1)**2

def write(track, start, samples, level=1., pan=0.):
    j = round(start*SR*B) % N
    if samples.ndim == 1:
        angle = np.clip(pan+1,0,2)*math.pi/4
        samples = samples[:,None]*np.array([math.cos(angle),math.sin(angle)],np.float32)
    samples = samples * level
    n = min(N-j,len(samples))
    bus[track][j:j+n] += samples[:n]
    if n<len(samples):
        bus[track][:len(samples)-n] += samples[n:]

def ensemble(start,p,duration,vel,mode,pan=0.,drift=0):
    """Bowed sections, low horns and sul tasto swells share a detuned unison engine.
    Formants have fixed centres in Hz, while oscillator pitch changes independently."""
    short = mode=='spicc'
    brass = mode=='horn'
    soft = mode=='air'
    count = 3 if short else (4 if brass else 6)
    rel = .085 if short else (.48 if soft else .24)
    atk = .014 if short else (.12 if brass else (.36 if soft else .13))
    length = duration * B
    atk = min(atk,length*.65)
    for i in range(count):
        a = atk*rand(.77,1.25)
        t = grid(length+rel)
        f = note(p) * 2**((rand(-7,7)+drift)/1200.)
        # Brief attack scoop, slow wander and individual vibrato depths.
        wob = (1 - np.exp(-t/.15)) * (0.00010 if brass else 0.00016 + rand(.00003,.00020))
        osc = f * (t + wob*np.sin((TAU*rand(4.8,5.9))*t+rand(0,6.28))
                   + .00028*np.sin((TAU*rand(.61,1.2))*t+rand(0,6.28))
                   + .0018*np.exp(-t/.055))
        osc = (osc+rand(0,1))*TAU
        if brass:
            strength = np.clip(t/.16,0,1)**.56*vel
            y = np.sin(osc + (.43+.41*strength)*np.sin(osc-.63))
            y += .26*np.sin(2*osc + strength*.81*np.sin(osc-.38))
            y = np.tanh((1.18+strength)*y)
            y = filt(y,65,1150+590*vel)
            y += .12*filt(noise(t),350,1200)*np.exp(-t/.26)
            y *= 1-.14*np.cos(t*rand(7.,10.)+rand(-2,2))*np.sin(np.minimum(1.,t/length)*np.pi)
            y += .34*filt(y,450,1160)
            y += .025*noise(t)*np.exp(-t/.028)
        else:
            # Sawtooth-like excitation. A bank of body resonances fills in the sound.
            y = np.sin(osc)
            n = min(18,int(5900/f))
            for k in range(2,n+1):
                hz = k*f
                body = (1.13 + .39*math.cos(hz/339) + .18*math.cos(hz/71))
                growl = 1.27 if 640<hz<1360 else 1
                y += body*growl*rand(.66,1.33)*np.sin(osc*k+rand(-.53,.53))/(k**(1.40 if soft else .99))
            grit = filt(noise(t),1150,5850)
            y += grit*(.055+(.18 if short else .072)*np.exp(-t/.046))
            y = filt(y,74,1360 if soft else (4300 if short else 3440))
            if not soft:
                # The bow-pressure envelope sweeps through the harmonics.
                y += (.19+.13*np.cos(t*rand(8.,18.)+rand(0,5))) * filt(y,580,2350)
                y += .09*unit(filt(noise(t),1110,4390)) * np.exp(-t/.081)
        shape = env(t,a,length,rel)
        if short:
            shape *= .035 + np.exp(-t/(.059+.03*vel))
        else:
            shape *= .81+.14*np.sin(math.pi*t/length)+.054*np.sin(t*rand(5.,9.)+rand(-1,1))
        place = np.clip(pan+((i%2)-.5)*rand(.36,1.22),-.95,.95)
        delta = rand(-.011,.015) if short else rand(-.032,.033)
        write(mode,start+(delta-a*.46)/B,unit(y)*shape,vel/count**.5,place)

def bell(start,p,vel,pan=0):
    # Felt and struck metal are layered, with different decay times.
    f = note(p)
    t = grid(2.6)
    y = np.zeros(len(t),np.float32)
    for m,v,k in [(1,1,1.7),(2.004,.32,2.7),(3.013,.21,4.2),(3.997,.11,7.),
                  (5.34,.08,8.),(6.011,.065,11.),(8.11,.04,14.)]:
        y += v*np.sin(TAU*f*m*t)*np.exp(-k*t)
    y += .10*filt(noise(t),530,4300)*np.exp(-t/.018)
    y *= env(t,.003,2.35,.24)
    write('bell',start,y,vel,pan)
    write('bell',start+.75,y,.21*vel,-.8*pan)
    write('bell',start+1.5,y,.11*vel,.84*pan)

def pedal(start,p,duration,level):
    t = grid(duration*B+.21)
    ang = TAU*note(p)*t
    y = np.sin(ang)+.23*np.sin(2*ang)+.087*np.sin(3*ang)
    write('bass',start,y*env(t,.038,duration*B,.21),level)
    for k in [-1,1]:
        saw = np.sin(ang*2*(1+k*.003)+1.09*np.sin(ang*2*(1+k*.003)))
        write('bass',start,saw*env(t,.025,duration*B,.14),.18*level,.55*k)

def pluck(start,p,vel,pan):
    ang = TAU*note(p)
    t = grid(.46)
    phi = ang*t+.07*np.exp(-t/.019)
    y = np.tanh(1.4*(np.sin(phi)+.44*np.sin(2*phi)+.19*np.sin(3*phi)))
    y += .16*np.sin(phi*5)*np.exp(-t/.063)
    y *= env(t,.005,.35,.105)*np.exp(-t/.092)
    write('motor',start,y,vel,pan)

def drum(start,p,v,pan=0):
    # Played skins, hand-tuned lower partials and a short beater transient.
    t = grid(.98)
    f = note(p)
    y = np.zeros_like(t)
    for mult,decay,vol in [(1,5.,.94),(1.51,7.,.32),(1.97,9.,.27),(2.39,12.,.25),(3.19,19.,.16)]:
        ph = f*mult*(t-.023*np.exp(-t/.038))
        y += vol*np.cos(TAU*ph+rand(0,1))*np.exp(-t*decay)
    y += .27*unit(filt(noise(t),90,970))*np.exp(-t/.085)
    y += .23*unit(filt(noise(t),930,4750))*np.exp(-t/.020)
    y *= env(t,.0015,.77,.21)
    write('drum',start,y,v,pan)

def kick(start,v):
    t = grid(.77)
    ph = TAU*(49*t-1.37*np.exp(-t/.021)-.43*np.exp(-t/.096))
    y = np.tanh(1.35*np.sin(ph))*np.exp(-t/.188)
    y += .11*unit(filt(noise(t),900,5100))*np.exp(-t/.015)
    write('sub',start,y*env(t,.001,.53,.22),v)

def snare(start,v):
    for i in [-1,1]:
        t = grid(.43)
        y = unit(filt(noise(t),970,8200))*np.exp(-t/.062)
        y += .94*unit(filt(noise(t),180,1250))*np.exp(-t/.079)
        y += 1.8*np.sin(TAU*(185*t-.37*np.exp(-t/.025)))*np.exp(-t/.067)
        write('top',start+i*.009,y*env(t,.001,.36,.066),v,.49*i)

def metal(start, v, pan):
    # Rim strike with a bundle of tiny rattling jingles.
    t = grid(.205)
    y = np.zeros(len(t), np.float32)
    for hz in (526, 918, 1359, 2120, 3493, 5350, 7313):
        y += .45*np.sin(TAU*hz*rand(.978,1.018)*t)*np.exp(-t*rand(33,86))
    y += .42*unit(filt(noise(t),3740,9750))*np.exp(-t/.045)
    write('metal',start,y*env(t,.0006,.12,.08),v,pan)

def shimmer(start,v,duration=.08,reverse=False):
    for i in [-1,1]:
        t = grid(duration)
        y = unit(filt(noise(t),4850,11900))
        for k in range(11):
            y += .065*np.sin(rand(2150,10700)*TAU*t)
        y *= env(t,.002,duration*.68,duration*.32)*np.exp(-t/(duration*.26))
        write('spark',start-(duration/B if reverse else 0),y[::-1] if reverse else y,v,.79*i)

def swell(end,duration,v):
    length = duration*B
    for i in [-1,1]:
        t = grid(length+.25)
        y = filt(noise(t),420,5100)
        y += .48*filt(noise(t),120,480)
        y += .040*np.sin(TAU*220*t+.19*np.sin(t*16))
        y *= env(t,length,length,.25)*(t/length)**1.35
        write('spark',end-duration,y,v,.89*i)
    shimmer(end,.21*v,length,True)

# MIDI pitch numbers are only a compact notation. No MIDI files or sampled instruments.
# Root, inner voices and upper suspension. The tonic opens in F# minor and
# reappears as the sixth degree when A major opens above the cloud layer.
chords = [
 (30,[49,54,57,68]),(26,[45,54,61,64]),(28,[47,52,56,66]),
 (30,[49,54,57,68]),(26,[45,54,61,64]),(25,[45,52,59,64]),
 (28,[47,52,56,66]),(23,[47,54,57,62]),
 (30,[49,57,64,68]),(26,[45,54,61,64]),(23,[47,54,61,62]),
 (28,[47,52,57,66]),(33,[52,57,61,71]),(32,[47,52,59,66]),
 (30,[49,54,57,64]),(26,[45,54,61,64]),(23,[47,54,57,62]),
 (28,[47,52,56,66])
]

def compose():
    for bar,(root,voices) in enumerate(chords):
        s = 4*bar
        vel = [.60,.63,.75,.79,.81,.84,.87,.90,.44,.53,.64,.92,1.,1.,.94,1.,1.,.93][bar]
        pedal(s,root,3.85,vel)
        for i,p in enumerate(voices):
            ensemble(s,p,3.97,vel*[.86,.81,.72,.68][i],'air',[-.22,.28,-.36,.23][i])
        if bar in [2,3,4,5,6,7,11,12,13,14,15,16,17]:
            for i,p in enumerate(voices[1:]):
                ensemble(s,p+12,3.97,vel*[.72,.74,.39][i],'bow',[-.33,.24,-.21][i])
    # Isolated glass notes over a muted opening motor. This figure returns legato.
    for a,p,v in [(0.,73,.97),(1.5,76,.76),(2.,80,.69),(3.5,78,.80),
                  (4.,73,.72),(5.5,76,.66),(6.5,69,.70),(8,71,.80),
                  (9.5,76,.66),(10,78,.66),(11,80,.64),
                  (32,73,.87),(33.5,76,.75),(34,80,.76),(35.5,78,.72),
                  (36,73,.80),(37.5,76,.69),(38,81,.85),(39,80,.66),
                  (40,78,.72),(41.5,73,.61),(42,74,.66),(43.5,78,.60),
                  (44,76,.65),(45,78,.61),(46,80,.73),(46.5,83,.56),
                  (47,85,.54),(48,88,.49),(50,85,.54),(51,83,.52),
                  (53.5,80,.45),(54,83,.52),(55,88,.44),
                  (56,85,.39),(60,81,.46),(64,86,.44),(68,83,.46)]:
        bell(a,p,v,rand(-.41,.41))
    # Bowed ostinato. Every other bar trades some sixteenths between the two groups.
    for b,(root,notes) in enumerate(chords):
        if b in [8,9]:
            continue
        start = b*4
        pace = .68 if b<3 else .99
        if b>=10 and b<12:
            pace = .62 if b==10 else .79
        for i,slot in enumerate([0.,.75,1.5,2.,2.75,3.5]):
            p = root+12 if i in [0,2,3] else notes[(i+1)%3]
            vel = [1.,.58,.88,.75,.55,.56][i] * pace
            if b in [12,13,14,15] and i in [1,4]:
                continue
            pluck(start+slot,p,vel,(-1)**i*.20)
        if b<3:
            continue
        for i,offset in enumerate([0,.5,1.,1.5,2.,2.5,3.,3.5]):
            if b==10 and i<3 or b==11 and i>=7 or b==17 and i>5:
                continue
            if b in [12,13,14,15] and i%2:
                continue
            vel = pace*[1,.44,.63,.89,.86,.48,.76,.52][i]
            p = [root+12,notes[0],notes[1],notes[0],root+12,notes[2],notes[1],notes[0]][i]
            ensemble(start+offset,p,.31,vel,'spicc',-.27)
            if b in [3,4,5,6,7,11,16,17]:
                ensemble(start+offset,notes[[2,1,2,1,2,1,0,1][i]]+12,.24,vel*.67,'spicc',.43)
                if i in [2,5,7] and b not in [11,17]:
                    ensemble(start+offset+.25,notes[1]+12,.18,.33,'spicc',.41)
    # The horn calls answer the opening bells. Violin octave at the sun break.
    melody = [
        (11.5,56,.47,.53),(12,61,1.39,.78),(13.5,64,.45,.65),
        (14,68,1.37,.76),(15.5,66,2.36,.83),(18,61,1.37,.67),
        (19.5,59,.43,.67),(20,57,2.75,.81),(23,59,.96,.72),
        (24,64,1.48,.84),(25.5,66,1.0,.73),(26.5,68,1.44,.86),
        (28,69,2.44,.80),(30.5,66,1.36,.69),(32,61,2.6,.48),
        (43.5,59,.44,.51),(44,61,1.49,.53),(45.5,66,1.46,.68),
        (47,68,.84,.77),(48,69,3.35,.97),(51.5,73,.48,.91),
        (52,71,1.47,.93),(53.5,68,1.47,.84),(55,64,1.,.82),
        (56,61,1.47,.86),(57.5,64,.47,.85),(58,68,1.47,.91),
        (59.5,66,3.4,.94),(63,61,.95,.87),(64,62,1.46,1.),
        (65.5,66,.47,.87),(66,69,1.47,.92),(67.5,71,2.38,1.),
        (70,68,.95,.87),(71,64,.87,.79)]
    for s,p,d,v in melody:
        ensemble(s,p,d,v,'horn',.09)
        if s>=44 or 12<=s<=31:
            ensemble(s,p+12,d,.97*v if s>=47 else .70*v,'bow',-.14)
            if s>=47:
                ensemble(s,p-12,d,.61*v,'horn',.32)
    # Percussion is intentionally sparse below the first exchange, then in two waves.
    for bar in range(18):
        base = 4*bar
        if bar in [8,9,10,11]:
            continue
        v = .46 if bar<3 else (1.03 if bar>=16 else .93)
        for k in ([0.,2.75] if bar<3 else [0.,1.5,2.75]):
            kick(base+k,v*(1. if k==0 else .69))
        for slot,p,g,pan in [(0,38,.79,.1),(.75,48,.42,-.42),(1.5,42,.55,.25),(2,45,.74,-.24),(3.25,50,.37,.33)]:
            if bar<3 and slot not in [0,.75,2]:
                continue
            drum(base+slot+rand(-.009,.009),p,v*g,pan)
        if bar>=3:
            snare(base+2,v*.77)
            if bar%2==0:
                snare(base+3.5,v*.28)
        for i in range(16):
            if i%2 and (bar<3 or bar in [12,13,14,15] or i not in [3,7,11,15]):
                continue
            shimmer(base+i/4+rand(-.006,.006),v*(.35 if i%4==2 else .16),.17 if i%4==2 else .075)
    for s in [0.,12.,20.,32.,48.,56.,64.]:
        shimmer(s,.62 if s<45 else 1.,1.95)
        drum(s,33,1.1,.07)
        kick(s+.035,.67)
    for s in [11.,30.,45.,62.,70.]:
        n = int(4*(2 if s!=11 else 1))
        for k in range(n):
            drum(s+k*.25,[47,50,45,42][k%4],.28+.5*k/n,(-1)**k*.38)
            if k%2==1:
                snare(s+k*.25,.27+.44*k/n)
    for s,d,v in [(12.,4.,.8),(32.,3.,.74),(47.3,6.,1.1),(64.,3.,.83),(72.,1.8,.50)]:
        swell(s,d,v)
    # A small stereo response to the low ostinato and its brass counterline.
    for b in (0,1,2,3,4,5,6,7,11,12,13,14,15,16,17):
        for i,(o,v) in enumerate([(.5,.52),(1.25,.34),(1.75,.52),(2.5,.58),(3.5,.39)]):
            metal(b*4+o+rand(-.010,.010),v*(.7 if b<3 else 1.),(-1)**(b+i)*.56)
    for b in [3,4,5,6,7,12,13,14,15,16,17]:
        for beat in [0.,1.5,2.75]:
            drum(b*4+beat+.028,32 if beat==0 else 36,.72 if beat==0 else .50,rand(-.14,.14))
    for s,p,d,v in [(48.,57,1.37,.49),(49.5,61,.48,.51),(50,64,1.48,.58),
                    (51.5,66,.42,.48),(52,68,1.4,.58),(53.5,64,1.35,.57),
                    (55.,59,.91,.53),(56.,57,1.3,.56),(57.5,61,.53,.59),
                    (58.,64,1.38,.6),(59.5,62,.45,.6),(60.,61,1.45,.53),
                    (61.5,57,.48,.62),(62.,54,1.41,.65),(63.5,52,.48,.57)]:
        ensemble(s,p,d,v,'bow',.56)
    # Brief breath on the middle shelf. Low eighths drive the last seconds of the climb.
    for i in range(12):
        drum(41+i*.5,42 if i%2 else 37,.18+.52*i/12,rand(-.35,.35))
    kick(32,.8)
    kick(47,.8)
    shimmer(47,.44,1.58)

def hall(x):
    """Early stereo reflections and a decorrelated synthetic tail, wrapped at the loop seam."""
    out = np.zeros_like(x)
    for side in [0,1]:
        t = grid(3.2)
        ir = filt(noise(t),155,7650)*np.exp(-t*3.07) + filt(noise(t),90,1750)*np.exp(-t*2.3)
        ir *= env(t,.049,2.91,.25)
        ir /= np.linalg.norm(ir)
        for k,g in [(.022,.19),(.034,.18),(.057,.25),(.088,.15),(.125,.16),(.18,.08)]:
            ir[int((k+rand(-.006,.006))*SR)] += g
        part = sig.oaconvolve(x[:,side]+.33*x[:,1-side],ir)
        out[:,side] = part[:N]
        out[:len(part)-N,side] += part[N:]
    return out

def measure(path):
    r = subprocess.run(['ffmpeg','-nostats','-i',str(path),'-filter:a',
          'loudnorm=I=-17:TP=-2:LRA=11:print_format=json','-f','null','-'],capture_output=True,text=True,check=True)
    return tuple(float(re.search('"input_'+k+'" : "([^"]+)"',r.stderr).group(1)) for k in ['i','tp','lra'])

def mix():
    # dB RMS at the energetic 80th-percentile quarter-second. Hall send, HPF.
    levels = dict(air=(-24,.51,116),bow=(-21.5,.47,161),horn=(-21.5,.46,134),
                  bell=(-26,.50,215),bass=(-20.1,.04,28),spicc=(-20.7,.31,118),
                  motor=(-23.3,.16,79),drum=(-20.9,.31,57),top=(-24.3,.29,195),
                  spark=(-29,.47,695),sub=(-21,.06,31),metal=(-31.7,.33,435))
    dry = np.zeros_like(bus['sub'])
    wet = np.zeros_like(dry)
    for name,z in bus.items():
        db,send,cut = levels[name]
        z = filt(np.concatenate((z[-12000:],z)),cut)[12000:]
        rms = np.sqrt(np.mean(z.reshape(120,-1)**2,axis=1))
        z *= 10**(db/20)/max(.001,np.percentile(rms[rms>.0001],80))
        dry += z
        wet += z*send
    y = dry+hall(wet)
    curve = np.interp(np.arange(N)/SR,[0,3.85,5.2,11.8,13.2,14.3,17.2,19.5,19.77,20.05,23,26.4,27.7,29.8,30.],
                      [-.55,-.7,-.5,.1,-.3,-1.1,.2,1.1,-1.8,.4,.22,.8,.95,-.1,-.55])
    y *= (10**(curve/20))[:,None]
    y = np.tanh(y*.58)
    # Bring down isolated peaks with a short lookahead and a continuous cyclic release.
    path = WORK/'master.wav'
    sf.write(path,y,SR,subtype='FLOAT')
    scale = 10**((-17.18-measure(path)[0])/20)
    y *= scale
    ceiling = .681
    peaks = maximum_filter1d(np.max(abs(y),axis=1),size=880,mode='wrap')
    window = np.hanning(711)
    gain = np.minimum(ceiling/(peaks+1.e-10),1.)
    gain = sig.fftconvolve(np.pad(gain,355,mode='wrap'),window/window.sum(),mode='valid')
    y *= gain[:,None]
    sf.write(path,y,SR,subtype='PCM_24')
    target = WORK/'sky_score.ogg'
    subprocess.run(['ffmpeg','-loglevel','error','-y','-i',str(path),'-c:a','libvorbis','-q:a','8',
                     '-metadata','title=Morning Across the Blue','-metadata','artist=Cinder Sky',str(target)],check=True)
    loudness,peak,span = measure(target)
    print('PCM, OGG (LUFS-I, dBTP, LRA):',measure(path),(loudness,peak,span))
    print('RMS by second',np.round(10*np.log10(np.mean(y.reshape(30,-1)**2,axis=1)),1))
    print('Loop boundary deltas',y[0]-y[-1])
    info = sf.info(target)
    assert (info.samplerate,info.channels,info.frames) == (SR,2,N)
    assert -18 <= loudness <= -16 and peak <= -2
    (AUDIO/target.name).write_bytes(target.read_bytes())

if __name__ == '__main__':
    compose()
    mix()
