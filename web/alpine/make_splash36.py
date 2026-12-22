"""Original procedural Cinder Sky lake impact. Run with NumPy, Python and FFmpeg.

    python3 web/alpine/make_splash36.py
"""
from pathlib import Path
import subprocess

import numpy as np


RATE = 48_000
N = int(3.5 * RATE)
TIME = np.arange(N) / RATE
HZ = np.fft.rfftfreq(N, 1 / RATE)
DEST = Path(__file__).resolve().parents[1] / 'public/audio/splash.m4a'


def synth():
    rng = np.random.default_rng(200735)
    mix = np.zeros((2, N))

    def noise(low, high):
        x = rng.standard_normal(N)
        mask = ((1 + (HZ/high)**6) * (1 + (low/(HZ+.001))**6))**-.5
        x = np.fft.irfft(np.fft.rfft(x)*mask)
        return x/x.std()

    def layer(low, high, width, times, levels):
        envelope = np.interp(TIME, times, levels)
        # Bass stays centred, the spray and foam spread out laterally.
        mid = noise(low, high) * np.sqrt(1-width*width)
        for ch in mix:
            ch += envelope * (mid + width * noise(low, high))

    # Slapping water, then two slower displacements with a falling pitch.
    for onset, start, end, decay, weight in [
        (0, 193, 55, .087, 1.09), (.054, 104, 35, .18, .75), (.18, 78, 32, .15, .32)
    ]:
        dt = np.maximum(TIME-onset, 0)
        fall = decay*.26
        phase = end*dt + (start-end)*fall*(1-np.exp(-dt/fall))
        mix += weight*(1-np.exp(-dt/.004))*np.exp(-dt/decay)*np.sin(2*np.pi*phase)

    layer(34, 120, .19, [0,.015,.082,.175,.29,.55,.88,1.35,2], [0,.67,.31,.68,.47,.28,.09,.052,0])
    layer(90, 410, .44, [0,.006,.042,.119,.25,.64,1.1,1.52,2.4], [0,.68,.35,.44,.29,.12,.085,.04,0])
    layer(340, 1060, .58, [0,.003,.035,.081,.15,.42,.8,1.2,1.55,2.7], [0,.39,.18,.24,.15,.067,.049,.072,.052,0])
    # The impact cuts a ribbon of spray, rising into a hiss at its crest.
    layer(1300, 5900, .79, [0,.004,.04,.083,.19,.33,.54,.95,1.3,1.85,2.8], [0,.22,.071,.14,.13,.081,.073,.032,.046,.022,0])
    layer(4700, 11300, .94, [0,.015,.11,.37,.74,1.12,1.59,2.36,3.32], [0,.038,.061,.03,.015,.011,.018,.011,0])

    layer(770, 2530, .75, [0,.028,.145,.37,.65,1.07,1.48,1.74,2.34,3.18], [0,.19,.14,.078,.045,.074,.093,.058,.033,0])
    layer(126, 690, .68, [0,.22,.57,.93,1.3,1.63,2.18,2.92], [0,.046,.083,.133,.12,.066,.041,0])
    # Clustered sheets return to the lake in independent bursts. Their
    # cavities ring for a few cycles as the trapped air escapes.
    for batch in range(48):
        landing = batch >= 15
        start = rng.uniform(.71,2.91) if landing else rng.uniform(.008,.41)
        length = rng.uniform(.04,.24)
        size = np.interp(start,[0,.5,.94,1.35,1.9,3],[1,.33,.46,.62,.35,.07])
        centre = rng.uniform(-.86,.86)
        for i in range(rng.integers(46,106)):
            splash = i < 5
            at = int(RATE*(start+rng.random()**1.6*length))
            freq = rng.uniform(170,665) if splash else 2**rng.uniform(9.1,12.5)
            tau = (.007 if splash else .0026)*rng.uniform(.65,1.48)
            t = TIME[:min(N-at,int(6*tau*RATE))]
            amp = size * rng.uniform(.093,.4) * (.53 if splash else .47)
            pitch = freq*(1+rng.uniform(.06,.38)*(1-np.exp(-t/tau)))
            envelope = (1-np.exp(-t/.00042))*np.exp(-t/tau)
            breath = rng.normal(0,.21,len(t))
            grain = amp*envelope*(np.sin(2*np.pi*pitch*t) + breath)
            pan = np.clip(centre+rng.normal(0,.24),-1,1)
            mix[:,at:at+len(t)] += np.sqrt([[1-pan],[1+pan]])*grain

    # Short broken reflections and a more diffuse return off the valley.
    for i,ch in enumerate(mix.copy()):
        impulse = rng.standard_normal(N) * np.exp(-TIME/.404) * np.minimum(1,TIME*8)
        impulse /= np.linalg.norm(impulse)
        a = np.fft.rfft(ch, 2*N)
        b = np.fft.rfft(impulse, 2*N)
        wet = np.fft.irfft(a*b/(1+(np.fft.rfftfreq(2*N,1/RATE)/1800)**2))[:N]
        mix[i] += .26 * wet
        for delay, gain in [(.114, .105), (.249,.075), (.503,.041)]:
            j = int(RATE*(delay+rng.uniform(-.012,.012)))
            mix[i,j:] += gain*ch[:-j]

    # Keep low frequencies centred and reserve space for score and engine.
    mix = np.tanh(mix*np.interp(TIME,[0,.19,.61,1.5,2.34],[.82,1.17,1.73,1.46,1.18]))
    band = (1+(24/(HZ+.01))**8)**-.5 * (1+(HZ/14500)**12)**-.5
    mix = np.fft.irfft(np.fft.rfft(mix)*band)
    mix *= np.interp(TIME, [0,.002,2.7,3.27,3.499], [0,1,1,.39,0])
    stem = (.67 * mix/np.max(np.abs(mix))).T.astype('<f4')
    # A gentle rise supports the second wave as the low end recedes.
    gain = np.interp(TIME,[0,.19,.46,1.7,2.35],[1.15,1.15,1.26,1.26,1.0])
    return (stem * gain[:,None]).astype('<f4')


if __name__ == '__main__':
    data = synth()
    subprocess.run(['ffmpeg','-loglevel','error','-y','-f','f32le','-ar',str(RATE),'-ac','2',
                    '-i','pipe:0','-c:a','aac','-b:a','224k','-movflags','+faststart',str(DEST)],
                   input=data.tobytes(),check=True)
