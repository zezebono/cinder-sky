"""Original dry crash, debris and fire stem. Combine with the game's impact.

    python3 web/alpine/make_ground37.py

The game plays impact at .66 and this synchronized layer at .40.
"""
from pathlib import Path
import subprocess

import numpy as np


RATE = 48_000
COUNT = round(8.2 * RATE)
TIME = np.arange(COUNT) / RATE
DEST = Path(__file__).resolve().parents[1] / 'public/audio/ground.m4a'


def synth():
    rng = np.random.default_rng(370245)
    track = np.zeros((2, COUNT))

    def noise(n, lo, hi):
        hz = np.fft.rfftfreq(n, 1 / RATE)
        band = ((1 + (lo/(hz+.01))**6) * (1 + (hz/hi)**6))**-.5
        wave = np.fft.irfft(np.fft.rfft(rng.standard_normal(n))*band, n)
        return wave / max(.001, wave.std())

    def spread(start, wave, pan):
        i = int(RATE * start)
        n = min(len(wave), COUNT-i)
        if n > 0:
            track[:, i:i+n] += np.sqrt([[1-pan], [1+pan]]) * wave[:n]

    def bed(lo, hi, level, width):
        mid = noise(COUNT, lo, hi) * np.sqrt(1-width**2)
        for ch in track:
            ch += level * (mid + width*noise(COUNT, lo, hi))

    # Compress successive layers of skin, ribs and heavy structure. The
    # blast already supplies plenty of sub-bass, so use a broad chesty
    # midrange for the deformation. Each fold chokes off the last scrape.
    for start, weight, pan, length in [
        (.014, .55, .01, .29), (.164, .68, -.13, .35), (.39, .54, .16, .44),
        (.788, .36, -.18, .36), (1.131, .28, .23, .39), (1.865, .21, .36, .31)
    ]:
        n = round(length*RATE)
        u = TIME[:n]
        flex = noise(n, 82, 288)
        buckle = noise(n, 318, 880)
        rasp = noise(n, 685, 3020)
        # Uneven stick/slip, more closely spaced at the start. Soft onsets
        # avoid the bright ping of an individual brittle piece bouncing.
        load = np.zeros(n)
        x = 0
        while x < length:
            age = np.maximum(0, u-x)
            strength = rng.uniform(.36,.93)
            load += strength*(1-np.exp(-age/.001))*np.exp(-age/rng.uniform(.007,.031))
            x += rng.uniform(.006,.022)*(1+2*x/length)
        envelope = (1-np.exp(-u/.004))*(1-u/length)**1.65
        crunch = .72*flex + .51*buckle + .41*rasp
        spread(start, weight*envelope*(load*crunch + .44*flex), pan)

    # The belly skids over rough ground under load. Low plate resonances
    # bend and smear as the metal twists. Feed broad, overlapping bands
    # from the same excitation, and let them slow down together.
    for start, duration, weight, pan in [(.08,1.86,.36,-.17),(.47,2.33,.24,.39),
                                          (1.72,1.59,.117,-.29)]:
        n = int(duration*RATE)
        u = TIME[:n]/duration
        # A nonuniform time axis gives both a falling pitch and a longer
        # gap between successive ridges at the end of the skid.
        path = np.cumsum(np.clip(1.46-u+.31*noise(n,1,6), .21, 1.93))
        path *= (n-1)/path[-1]
        body = noise(n, 97, 338) + .48*noise(n, 396, 627)
        edge = .42*noise(n, 590, 1570) + .38*noise(n, 1280, 3680)
        pressure = np.clip(.70+.4*noise(n,2,12)+.29*noise(n,31,106), .04, 1.68)
        drag = pressure*body + pressure**1.71*edge
        texture = np.interp(path, np.arange(n), drag)
        envelope = (1-np.exp(-u*25))*(1-u)**1.17
        spread(start, weight*texture*envelope, pan)

    # Loose earth expands across the stereo field. Rolling clumps have
    # progressively less energy, with enough space for the fire underneath.
    soil = np.interp(TIME, [0,.08,.37,.86,1.54,3.34], [0,.126,.21,.141,.061,0])
    bed(86, 566, soil, .48)
    bed(570, 2150, soil*.52, .66)
    bed(1620, 5400, soil*.21, .81)
    for _ in range(180):
        start = .045+rng.random()**1.33*2.26
        tau = rng.uniform(.011,.057)
        n = int(5*tau*RATE)
        u = TIME[:n]
        gain = (.062 + .32*rng.random()**3)*np.exp(-start/1.41)
        grain = noise(n, 72, rng.uniform(530, 2280))
        spread(start, grain*gain*(1-np.exp(-u/.002))*np.exp(-u/tau), rng.uniform(-.77,.77))

    # Turbulent low flame rolls, fluttering gas, and localized crackle
    # clusters. The noise modulation keeps the fire from sounding looped.
    plume = np.interp(TIME, [0,.16,.51,1.24,2.66,4.83,7.48,8.2],
                      [0,.06,.16,.21,.17,.14,.128,.105])
    swell = np.clip(1+.24*noise(COUNT,.55,2.1)+.12*noise(COUNT,3,9), .27, 1.64)
    bed(49, 188, plume*swell, .27)
    bed(166, 525, plume*.62*swell, .48)
    bed(425, 1710, plume*.34*swell, .71)
    bed(1550, 5680, plume*.105*swell, .78)
    for _ in range(170):
        start, side = rng.uniform(.21,8.16), rng.uniform(-.73,.73)
        volume = (.054+.28*rng.random()**4)*min(1, start*.56)
        for _ in range(rng.integers(2,9)):
            tau = rng.uniform(.0011,.0094)
            n = int(6*tau*RATE)
            u = TIME[:n]
            crack = noise(n, 260, rng.uniform(1300,5700))
            spread(start, volume*crack*np.exp(-u/tau), side)
            start += rng.exponential(.018)
            volume *= .64

    # Low, rasping plate buckles. Bow and twist the pitch with the load,
    # then release it abruptly. The modes never ring freely after release.
    for start, duration, pitch, pan, gain in [(.226,.59,216,-.17,.157),
                                             (.72,.67,177,.28,.123),
                                             (1.33,.53,122,-.4,.087)]:
        n = round(duration*RATE)
        u = TIME[:n]/duration
        bend = 1.05-.41*u+.16*np.sin(5*u)+.065*noise(n,4,18)
        drive = .68+.35*noise(n,5,44)
        force = np.sin(np.pi*u)**.69*drive
        groan = np.zeros(n)
        for mode in [1,1.69,2.56,3.75]:
            phase = np.cumsum(pitch*mode*bend+noise(n,6,46)*31)
            groan += np.sin(2*np.pi*phase/RATE) / mode**.81
        spread(start, gain*groan*force, pan)

    # Broken returns from open slopes, followed by a diffuse dark tail.
    for ch, dry in zip(track, track.copy()):
        tail = rng.standard_normal(COUNT)*np.exp(-TIME/.31)*np.minimum(1,TIME*9)
        tail /= np.linalg.norm(tail)
        hz = np.fft.rfftfreq(2*COUNT,1/RATE)
        wet = np.fft.rfft(dry,2*COUNT)*np.fft.rfft(tail,2*COUNT)/(1+(hz/2100)**2)
        ch += .23*np.fft.irfft(wet)[:COUNT]
        for delay, level in [(.092,.089),(.194,.058),(.423,.042)]:
            j = int((delay+rng.uniform(-.014,.014))*RATE)
            ch[j:] += dry[:-j]*level

    hz = np.fft.rfftfreq(COUNT, 1/RATE)
    eq = ((1+(31/(hz+.01))**8)*(1+(hz/13500)**10))**-.5
    mix = np.fft.irfft(np.fft.rfft(np.tanh(track*1.03))*eq)
    mix *= np.interp(TIME, [0,.002,7.46,7.94,8.199], [0,1,1,.46,0])
    return (.78*mix.T/np.max(np.abs(mix))).astype('<f4')


if __name__ == '__main__':
    subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(RATE),'-ac','2',
                    '-i','pipe:0','-c:a','aac','-b:a','208k','-movflags','+faststart',
                    str(DEST)], input=synth().tobytes(), check=True)
