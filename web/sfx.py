"""Synthesize Cinder Sky's three short animation cues from oscillators and noise.
Run python3 web/sfx.py with NumPy, SciPy and FFmpeg installed.
"""
from pathlib import Path
import subprocess

import numpy as np
from scipy.signal import butter, fftconvolve, sosfilt

OUT = Path(__file__).resolve().parent / 'public' / 'audio'
SR = 48000


def band(x, lo, hi):
    return sosfilt(butter(2, [lo, hi], btype='bandpass', fs=SR, output='sos'), x, axis=0)


def ramp(t):
    return np.sin(np.pi/2 * np.clip(t, 0, 1))**2


def tone(hz):
    return np.sin((2*np.pi/SR) * np.cumsum(hz))


class Cue:
    def __init__(self, seconds, seed):
        self.rng = np.random.default_rng(seed)
        self.t = np.arange(round(seconds*SR))/SR
        self.mix = np.zeros((len(self.t), 2))

    def air(self, lo, hi):
        x = band(self.rng.standard_normal(len(self.t)), lo, hi)
        return x / np.std(x)

    def add(self, signal, pan=0):
        self.mix[:, 0] += signal * np.sqrt(1-pan)
        self.mix[:, 1] += signal * np.sqrt(1+pan)

    def strike(self, at, gain, pitch, pan):
        # Three resonances and a brief tap with a softer low thud.
        t = np.maximum(self.t - at, 0)
        x = .54 * self.air(3200, 10000) * np.exp(-t/.0045)
        x += .77 * self.air(220, 1300) * np.exp(-t/.016)
        for hz, amp, decay in [(368, .41, .031), (942, .23, .039), (2405, .13, .052)]:
            x += amp * np.sin(2*np.pi*pitch*hz*t) * np.exp(-t/decay)
        x += 1.28 * tone(85*pitch + 149*np.exp(-t/.013)) * np.exp(-t/.058)
        self.add(gain * x * ramp(t/.0014), pan)

    def slide(self, reverse=False):
        # Slow lead-in and run-out on two slightly offset stereo layers.
        for side in [-1, 1]:
            t = self.t - .055 - side*.009
            f = ramp(t/.14) * ramp((.474-t)/.125)
            pos = 1-t/.47 if reverse else t/.47
            noise = .184*self.air(420, 1490) + .074*self.air(2040, 6200)
            grain = .93 + .078*tone(30 + 56*f) + .044*self.air(4, 31)
            hz = (182 + 127*f + 40*pos) * (1.0 + side*.012)
            hum = .14*tone(hz) + .069*tone(hz*3.17)
            self.add((noise*grain + hum)*f, side*.75)

    def rush(self):
        t = self.t
        pan = .43 * np.tanh((t-.17)/.081)
        swell = ramp(t/.046) * np.exp(-t/.265)
        low = tone(48 + 101*np.exp(-t/.046))*ramp(t/.012)*np.exp(-t/.112)
        self.add(1.05*low + .57*self.air(53, 255)*swell)
        # A pitched layer briefly rises above the broad wind sound.
        self.add(.17*tone(192 + 413*np.exp(-t/.15))*swell, pan)
        for side in [-1, 1]:
            texture = .88 + .094*self.air(12, 43) + .071*self.air(55, 92)
            wind = .41*self.air(168, 841) + .193*self.air(810, 2840)
            edge = .11*self.air(2700, 9300)*ramp(t/.012)*np.exp(-t/.102)
            tail = .124*self.air(124, 631)*ramp(t/.12)*np.exp(-t/.47)
            self.add(swell*texture*wind + edge + tail, pan + side*.52)

    def save(self, name, drive):
        # Brief, diffuse early reflections. Keep low-frequency movement centered.
        n = round(.215*SR)
        ir = band(self.rng.standard_normal((n, 2)), 300, 5200)
        ir *= np.exp(-np.arange(n)[:, None]/(.047*SR))
        ir[:round(.009*SR)] = 0
        ir /= np.linalg.norm(ir, axis=0)
        room = fftconvolve(self.mix.mean(axis=1)[:, None], ir, axes=0)[:len(self.t)]
        x = np.tanh(drive*band(self.mix + .26*room, 35, 15400))
        x *= ramp((self.t[-1]-self.t)/.081)[:, None]
        x *= .49 / np.max(abs(x))  # Leave headroom for AAC overshoot.
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'f32le',
            '-ar', str(SR), '-ac', '2', '-i', 'pipe:0', '-c:a', 'aac', '-b:a',
            '160k', '-movflags', '+faststart', str(OUT/(name+'.m4a'))],
            input=x.astype('<f4').tobytes(), check=True)


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    unfold = Cue(.64, 14)
    unfold.strike(.005, .74, 1.18, -.37)
    unfold.strike(.044, .57, .89, .35)
    unfold.slide()
    unfold.strike(.495, .38, .81, .1)
    unfold.save('unfold', 1.16)

    whoosh = Cue(1.55, 15)
    whoosh.rush()
    whoosh.save('whoosh', 1.08)

    shut = Cue(.81, 16)
    shut.slide(reverse=True)
    shut.strike(.474, .37, 1.44, .4)
    shut.strike(.530, .90, .85, -.16)
    shut.strike(.557, .30, 1.31, .26)
    shut.save('shut', 1.1)
