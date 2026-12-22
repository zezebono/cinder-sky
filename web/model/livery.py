"""Generate 4096-square PBR atlases from original vector paintwork.
From the project root run python web/model/livery.py [f22|su57].
Requires NumPy, Pillow and OpenCV. No source photos or remote assets.
The checked-in maps use macOS DIN Alternate Bold. Outside macOS, set
CINDER_SKY_FONT to the path of a condensed bold TrueType font to regenerate.
The first 3072 columns split into upper and lower maps, with dedicated
upright islands at the corners. The remaining 1024 columns carry two
higher-density close-up saddle strips. Constants are shared with finish.py.
The paint JPEG is sRGB. Packed PNG data is linear, with roughness in G
and metalness in B. The normal PNG uses the glTF positive-Y convention.
All placement coordinates are in the static game art coordinate system.
"""
from math import sin, cos, pi, hypot
from pathlib import Path
import sys
import os
import cv2 as cv
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from finish import W,H,S,PLATE_W,BROW_START,BROW_X,BROW_DENSITY

out = Path(__file__).parent / 'maps'
out.mkdir(exist_ok=True)
width = PLATE_W//2
font_path = (os.environ.get('CINDER_SKY_FONT') or os.environ.get('RAINLINE_FONT')
             or '/System/Library/Fonts/Supplemental/DIN Alternate Bold.ttf')

def noise(w,h,nearest=False):
    return cv.resize(np.random.standard_normal((h,w)).astype('f'),(width,H),interpolation=cv.INTER_NEAREST if nearest else cv.INTER_CUBIC)

def stamp(sheet, pts, colour, thick=0, close=False):
    ps=np.array(pts,np.int32)
    if thick:
        cv.polylines(sheet,[ps],close,colour,thick,cv.LINE_AA)
    else:
        cv.fillPoly(sheet,[ps],colour,cv.LINE_AA)

def star(cx,cy,r):
    return [(cx+sin(t*pi/5)*r*(1 if t%2==0 else .42),cy-cos(t*pi/5)*r*(1 if t%2==0 else .42)) for t in range(10)]

def clipped(x,y,w,h,b=.065):
    a=min(w*.49,h*.49,b)
    return [(x-w/2,y-h/2+a),(x-w/2+a,y-h/2),(x+w/2-a,y-h/2),(x+w/2,y-h/2+a),
            (x+w/2,y+h/2-a),(x+w/2-a,y+h/2),(x-w/2+a,y+h/2),(x-w/2,y+h/2-a)]

def field(su,low):
    np.random.seed(39+211*int(su))
    x=(np.arange(width,dtype='f')+.5)/S-.23
    y=((np.arange(H,dtype='f')+.5)/S-11.)[:,None]
    clouds=noise(8,17)
    mottled=noise(26,72)
    if su:
        # Silver over a mist-blue satin undercoat. The two swept ribbons
        # share vertices across the separate sheets at the wing roots.
        base=(158,164,167) if low else (143,153,161)
        paint=np.full((H,width,3),base,np.uint8)
        pearl=(184,188,189)
        pale=(168,175,179)
        slate=(100,112,122)
        zinc=(121,133,142)
        def splinter(color,pts):
            if low:
                color=tuple(round(.64*a+.36*b) for a,b in zip(color,base))
            stamp(paint,[(round((a+.23)*S),round((b+11.)*S)) for a,b in pts],color)
        # Forward cheeks remain pale. A tapered slate collar starts at
        # the aft canopy, breaking into a pair of cool shoulder facets.
        splinter(pale,[(-.23,-11.),(2.57,-11.),(2.67,-2.84),(1.18,-3.66),(.79,-3.22),(-.23,-4.79)])
        splinter(zinc,[(-.23,-6.47),(.54,-6.15),(1.19,-4.48),(.91,-4.62),(2.84,-2.39),(2.23,-1.61),(.97,-2.29),(.41,-1.68),(-.23,-2.13)])
        splinter(slate,[(-.23,-5.65),(.52,-5.76),(.987,-5.29),(.86,-5.02),(1.962,-3.221),(1.382,-3.442),(2.572,-1.112),(.756,-2.204),(.402,-3.224),(-.23,-3.553)])
        splinter(zinc,[(.552,-2.97),(1.875,-1.11),(3.438,.894),(2.864,1.064),(4.159,3.624),(2.74,3.11),(2.49,4.12),(.97,2.538),(.415,1.836),(1.796,1.965)])
        # Large, sharp areas on the outer wing and stabilizer.
        splinter(slate,[(3.172,-.724),(5.881,1.576),(7.66,4.22),(6.228,3.582),(6.738,4.789),(5.016,3.756),(4.617,4.181),(3.801,2.829),(4.769,3.038)])
        splinter(zinc,[(7.583,4.021),(7.294,5.16),(6.224,5.241),(5.531,3.624),(6.318,3.939),(5.636,2.476)])
        splinter(zinc,[(.372,2.149),(1.688,3.078),(2.385,3.073),(2.873,4.089),(2.51,4.12),(3.699,5.761),(3.173,5.671),(4.801,7.913),(3.194,7.415),(1.882,5.511),(.741,4.929)])
        splinter(slate,[(3.255,5.008),(4.506,6.026),(5.486,7.18),(4.949,7.799),(4.332,6.971),(4.481,7.399),(3.845,7.008)])
        splinter(pale,[(-.23,3.604),(.921,4.781),(.381,4.578),(1.196,6.912),(.21,8.946),(-.23,9.967)])
        # Chevron through the crown and a second, broad silver sweep.
        splinter(pale,[(-.23,-3.75),(.306,-3.722),(1.253,-1.786),(.643,-1.955),(2.152,.791),(.993,.31),(1.843,2.007),(.398,1.141),(-.23,.23)])
        splinter(pearl,[(.39,-4.105),(1.119,-3.471),(2.62,-1.049),(1.753,-1.296),(4.399,2.034),(3.024,1.738),(4.316,4.274),(2.765,2.99),(1.903,.736),(2.776,.926),(.868,-1.84),(1.377,-1.657)])
        splinter(pale,[(2.124,-3.451),(2.76,-3.218),(3.693,-.663),(5.369,1.908),(4.151,1.125),(4.505,1.819),(3.506,.806),(2.382,-.945),(2.768,-.829)])
        splinter(pearl,[(2.343,3.97),(3.759,5.694),(3.11,5.515),(4.608,7.785),(3.77,7.446),(2.593,5.509),(2.867,5.649)])
        splinter(pale,[(4.637,2.134),(5.943,3.871),(5.328,3.71),(6.371,5.307),(5.769,5.103),(4.947,3.364),(5.309,3.488)])
    else:
        clouds2=np.clip(clouds,-2.,2.)*.11 + mottled*.035
        d=np.full_like(clouds2,-1.)
        for cx,cy,w,h in [(1.04,3.95,.8,2.01),(.57,.46,1.93,2.15),(1.95,-1.8,.77,1.48),(2.75,.49,1.3,1.28),(4.2,1.5,1.49,1.1),(3.6,2.45,1.1,.91),(3.25,6.5,1.23,.89),(3.9,7.08,.54,.56),(1.25,-.21,1.82,1.16)]:
            d=np.maximum(d,1.09-((x-cx)/w)**2-((y-cy)/h)**2)
        w=np.clip((d+clouds2*2.)*1.29+.47,0.,1.)
        if low:w*=.38
        light=[151,152,153] if low else [142,143,143]
        paint=np.clip(np.array(light,'f')-w[...,None]*np.array([29,28,27],'f'),0,255).astype('uint8')
    heightmap=np.full((H,width),130,np.uint8)
    variation=np.full_like(heightmap,126)
    linework=np.zeros_like(variation)
    ink=(42,50,59)
    silver=(173,175,175) if not su else (176,181,183)
    under=(87,93,99)
    front=(181,185,185) if su else (119,121,120)
    def xy(p):
        return int(round((p[0]+.23)*S)),int(round((p[1]+11.)*S))
    def shape(pts,fill=None,th=0,dark=120,rv=False,closed=False,offset=None):
        ps=[xy(p) for p in pts]
        if fill: stamp(paint,ps,fill)
        if offset is not None:stamp(variation,ps,offset)
        if th:
            stamp(linework,ps,dark,th,closed)
            stamp(heightmap,ps,94 if dark<100 else 76,th,closed)
        if rv:
            for (x0,y0),(x1,y1) in zip(ps,ps[1:]+ps[0:int(closed)]):
                n=max(1,round(hypot(x0-x1,y0-y1)/15.))
                for i in range(n):
                    f=(i+.5)/n
                    length=max(1.,hypot(x1-x0,y1-y0))
                    px=round(x0+(x1-x0)*f-3.5*(y1-y0)/length)
                    py=round(y0+(y1-y0)*f+3.5*(x1-x0)/length)
                    cv.circle(linework,(px,py),1,83,-1,cv.LINE_AA)
                    cv.circle(heightmap,(px,py),1,90,-1,cv.LINE_AA)
    def flat(pts,colour):
        shape(pts,colour)
    def seam(pts,weight=88,rivets=False,th=1):
        shape(pts,th=th,dark=weight,rv=rivets)
    def panel(pts,strength=94,rv=True,delta=None):
        shape(pts,th=1,dark=strength,rv=rv,closed=True,offset=delta or int(np.random.randint(107,143)))
    def tag(a,b,size=.13):
        for row in range(4):
            x0 = a
            for k in range(5):
                n = 1+((k*3+row*5+int(a*30))%5)
                w = n*.041*size
                stamp(paint,[xy((x0,b+row*.012)),xy((x0+w,b+row*.012))],(68,75,79),1)
                x0+=w+.012
        flat(clipped(a-.021,b+.017,.011,.047,.001),(81,86,90))
    def ghost(x0,y0,r,vertical=False):
        # Individual, paint-toned line motifs. Each side has a shallow V
        # with a shorter second dash, entirely in muted silver and grey.
        for off,length in [(0,1),(.39,.62)]:
            pts=[(-length,-.24+off),(0,.23+off),(length,-.24+off)]
            if vertical:pts=[(y,x) for x,y in pts]
            q=[xy((x0+a*r,y0+b*r)) for a,b in pts]
            stamp(paint,q,(147,150,150),5)
            stamp(paint,q,(108,114,119),2)
    # Nose cone and shoulder stripe.
    n=-7.67 if su else -7.774
    split=[(-.3,n-.11),(0,n-.1),(.27,n-.074),(.32,n-.075),(.42,n-.068),(.7,n-.041),(1.18,n+.085),(1.54,n+.108)]
    shape([(-.3,-11),(1.58,-11)]+split[::-1],front,offset=154)
    seam(split,104,False,1)
    if not su:
        shape([(a,b+.056) for a,b in split]+split[::-1],(153,155,154))
        seam([(a,b+.056) for a,b in split],55)
    lip=[(1.21,-7.57),(1.36,-6.39),(1.44,-4.64),(1.43,-4.16),(1.72,-3.66),(2.15,-3.4),(2.55,-2.64)]
    flat(lip+[(3.,-2.61),(2.18,-4.08),(1.85,-4.6),(1.8,-7.57)],silver)
    seam(lip,52,False)
    if low:
        # Longitudinal paint uninterrupted by stretched outlines under the nose.
        seam([(.284,-7.44),(.397,-7.32),(.481,-6.47),(.532,-6.31),(.576,-4.021)],43)
    seam([(-.2,-3.8),(.4,-3.74),(.855,-3.6),(1.15,-3.6),(2.14,-2.89)],91,True)
    # Angular skin shelves; left & right align over the crown.
    for idx,(a,b) in enumerate([(-2.42,-1.72),(-1.57,-.96),(-.593,-.13),(.98,1.54),(2.28,2.64),(3.6,3.22),(4.77,4.11),(5.42,5.1),(5.93,5.725),(6.5,6.09)]):
        pts=[(-.1,a),(.16,a),(.52,a+(b-a)*.29),(.61,a+(b-a)*.29+.042),(.689,a+(b-a)*.29),(.832,a+(b-a)*.43),(1.28,b),(1.34,b+.061),(1.4,b),(1.73,b),(2.48,b+.219)]
        seam(pts,62 if idx<6 else 92,idx%3==1)
    for a in [.412,1.408,2.346]:
        seam([(a,-2.916),(a,-1.21),(a+.086,-1.073),(a+.086,1.78),(a,1.927),(a,4.434),(a-.074,4.584),(a-.074,6.248)],48)
    if not low:
        for xx,yy,ww,hh in [(0,-2,.605,.82),(0,-.772,.534,1.28),(.634,.34,.248,.475),(.976,.918,.345,.621),(0,1.24,.43,.491),(.654,2.69,.346,.589),(0,2.041,.547,.704),(1.116,3.626,.361,.714),(.643,4.288,.38,.676),(1.714,1.735,.354,.405),(1.697,.097,.285,.46),(.633,-.873,.244,.417),(1.468,-1.594,.234,.544)]:
            panel(clipped(xx,yy,ww,hh,.057),80)
        for a,b,ww,num in [(0,-.93,.156,5),(.64,2.499,.095,6),(1.116,3.42,.106,7),(.634,-.98,.072,5)]:
            for k in range(num):stamp(paint,[xy((a-ww,b+k*.054)),xy((a+ww,b+k*.054))],ink,4)
        for a,b in [(.51,.83),(.99,1.399),(.21,1.858),(.965,4.13),(1.474,.783),(1.47,3.656),(1.574,1.234),(.614,-2.65)]:
            tag(a,b)
        for i in range(2):
            seam([(0,2.163+i*.092),(.238,2.26+i*.092)],160,False,4)
    else:
        for x0,y0,w,h in [(.629,-1.,1.02,3.8),(.576,1.96,.95,1.73),(1.8,1.872,.86,1.71),(.497,3.785,.799,1.11),(1.205,4.5,.405,.829)]:
            flat(clipped(x0,y0,w+.084,h+.07,.142),silver)
            flat(clipped(x0,y0,w,h,.126),(130,141,152))
            panel(clipped(x0,y0,w,h,.126),122)
    # Hand-traced wing and rear plane outlines, continuous across moving patches.
    for tail in [False,True]:
        def wing(t,v):
            if not tail:
                if su:a,lead,trail=1.314+6.086*t,-2.762+6.384*t,min(5.796-.878*t,11.574-7.168*t)
                else:a,lead,trail=1.066+5.778*t,-2.33+5.292*t,min(6.26-1.63*t,10.32-6.32*t)
            else:
                if su:a,lead,trail=2.298+2.93*t-.256*v*t**5,4.075+2.835*t,8.126-.403*t
                else:a,lead,trail=1.017+3.461*t,4.373+3.056*t,min(7.46+3.745*t,9.765-1.074*t)
            return a,lead*(1-v)+trail*v
        start=.28 if tail else (.275 if su else .19)
        us=np.linspace(start,1.015,39)
        leading_band = (.201 if tail else .293) if su else (.252 if tail else .338)
        trailing_band = -.102 if su else (-.139 if tail else -.147)
        for end,rim in [(0,leading_band),(1,trailing_band)]:
            line=[(a,b+rim+((k%2)*.021 if not su else 0.)) for k,(a,b) in enumerate(wing(t,end) for t in us)]
            flat(line+[(a,b-rim*1.6) for a,b in line[::-1]],silver)
            seam(line,76,False)
        for t in [.333,.591,.814,.945]:
            panel([wing(t,.236),wing(t+.042,.277),wing(t+.042,.581),wing(t,.56)],54,False)
            seam([wing(t,.088),wing(t,.423),wing(t+.023,.464),wing(t+.023,.699),wing(t,.704),wing(t,.94)],68,True)
        for v in [.144,.648,.705 if not tail else .792]:
            seam([wing(t,v) for t in us],109 if v>.69 else 54,True,2 if v>.69 else 1)
        for a,b in [(.396,.467),(.483,.593),(.704,.455),(.757,.338),(.451,.321),(.567,.378)]:
            x0,y0=wing(a,b)
            panel(clipped(x0,y0,.253 if not tail else .177,.392 if not tail else .171))
            tag(x0-.05,y0+.066,.079)
        flat([wing(.971,0),wing(1.016,0),wing(1.016,1),wing(.971,1)],silver)
        seam([wing(.971,.1),wing(.971,.94)],119)
    # Short dashes broken at the outboard access panels.
    for k in range(16):
        t=.384+.019*k
        a,b=(1.314+6.086*t, -2.762+6.384*t) if su else (1.066+5.778*t,-2.33+5.292*t)
        if k not in [0,6,7,15]:
            stamp(paint,[xy((a,b+.532)),xy((a+.091,b+.617))],(59,66,73),2)
    for a,b in [(3.254,2.05),(3.46,2.51),(2.64,1.28),(4.045,2.65),(4.156,3.42),(3.731,3.441)]:
        for j,r in enumerate([.067,.021]):
            pt=xy((a,b))
            cv.circle(linework,pt,round(r*S),149 if j==0 else 83,1,cv.LINE_AA)
            cv.circle(heightmap,pt,round(r*S),75,1,cv.LINE_AA)
        tag(a+.091,b+.022,.095)
    if su:
        ghost(5.37,3.026,.282)
        if not low:
            stamp(paint,[xy(t) for t in [(1.18,-1.824),(1.683,-1.055),(1.527,-1.09),(2.97,.963),(2.85,.936),(3.141,1.309)]],(150,108,103),1)
    else:
        a,b=5.13,2.765
        color=(63,70,77)
        flat(clipped(a,b,1.053,.197,.016),color)
        flat(clipped(a,b,.989,.106,.014),(142,148,154))
        cv.circle(paint,xy((a,b)),49,color,-1,cv.LINE_AA)
        flat(star(a,b,.232),(166,171,174))
    # Uprights get a separate atlas island. Orient lettering from each exterior.
    h=2.17 if su else 3.027
    def fin(u,v):
        a,b=(3.28+u*2.46,7.344-u*.676) if su else (3.27+u*1.498,7.552-u*1.424)
        return 6.885-u*h,a+(b-a)*v-13.84
    flat([(3.61,-10.9),(7.42,-10.9),(7.42,-5.845),(3.61,-5.845)],(124,128,132) if not su else (156,164,169))
    if su:
        flat([fin(.052,.083),fin(.354,.012),fin(.905,.556),fin(.69,.481),fin(.673,.69),fin(.318,.548),fin(.224,.762)],(120,131,140))
        flat([fin(.058,.404),fin(.421,.686),fin(.382,.475),fin(.807,.921),fin(.682,.964),fin(.534,.807),fin(.591,.953),fin(.147,.723)],(182,186,188))
        flat([fin(.532,.01),fin(.82,.269),fin(.742,.294),fin(.918,.593),fin(.593,.368)],(137,147,153))
    for a,b in [(0,.06),(.955,1.)]:
        flat([fin(0,a),fin(1,a),fin(1,b),fin(0,b)],silver)
    for t in [.085,.323,.925]:
        seam([fin(t,0),fin(t,1)],52,t==.085)
    for v in [.057,.16,.732,.951]:
        seam([fin(0,v),fin(1,v)],91 if v==.732 else 49,v==.732,2 if v==.732 else 1)
    flat([fin(.92,0),fin(1.04,-.2),fin(1.04,1.2),fin(.92,1)],ink if not su else silver)
    flat([fin(.898,0),fin(.903,0),fin(.903,1),fin(.898,1)],silver)
    # Keep the inner stabilizer surfaces free from mirrored markings.
    for target in [paint,variation,linework,heightmap]:
        xx,yy=xy((3.646,-10.86))
        xc,yc=xy((7.419,-6.035))
        target[yy+5*S:yc+5*S,xx:xc]=target[yy:yc,xx:xc]
    if su:
        ghost(*fin(.671,.555),.269,vertical=True)
    else:
        for text,sz,u,z0 in [('FF',146,.645,5.339),('AF   052',52,.457,5.339),('CINDER SKY',24,.956,5.39)]:
            font=ImageFont.truetype(font_path,sz)
            x0,y0,x1,y1=font.getbbox(text)
            stamp_img=Image.new('L',(x1-x0+10,y1-y0+10))
            ImageDraw.Draw(stamp_img).text((5-x0,5-y0),text,font=font,fill=255)
            glyph=np.array(stamp_img).T
            if low:glyph=glyph[::-1]
            xx,yy=xy((fin(u,.5)[0],z0-13.84))
            hh,ww=glyph.shape
            dst=paint[yy-hh//2:yy-hh//2+hh,xx-ww//2:xx-ww//2+ww]
            dst[:]=dst.astype('f')+(np.array([42,48,55] if sz>20 else [182,185,186])-dst.astype('f'))*glyph[...,None]/255
    # Isolated access sheets pick up different satin angles. A few narrow
    # strips at the panel joins catch the broad sky reflection.
    broad=cv.GaussianBlur(linework,(0,0),6.5).astype('f')
    heat=np.clip((y-4.6)*1.84,0.,1.)*np.clip((7.31-y)*1.73,0.,1.)
    band=np.clip((.59-np.abs(x-(1.44 if su else 1.02)))*8.,0.,1.)
    relief=heat*band
    # Hairline finish breaks and clipped accents on the rear panels.
    if not low:
        for x0,y0 in [(.514,2.986),(.923,4.434),(1.356,4.095),(1.54,5.646),(1.239,5.975)]:
            tag(x0,y0,.101)
            for j in range(3):
                flat(clipped(x0+.073*j,y0+.083,.047,.011,.002),ink)
        for x0 in ([.843,1.969] if su else [.584,1.498]):
            seam([(x0,4.514),(x0,5.305),(x0-.042,5.437),(x0-.042,6.114),(x0-.074,6.445)],93,True)
        for x0 in ([1.046,1.289,1.549] if su else [.783,1.054,1.347]):
            seam([(x0,5.46),(x0,5.86),(x0+.035,5.952),(x0+.035,6.36)],62,False)
    # Mottling, weathering, scribed grooves, flow-aligned fine scuffs.
    groove=cv.GaussianBlur(linework,(0,0),2.5)
    v=variation.astype('f')-126
    haze=1.2*clouds+1.42*mottled+1.38*noise(119,320)+1.2*noise(520,624)
    drag=noise(532,18)
    age=np.clip((y-2.35)/4.,0.,1.)*np.clip((2.6-x)/.6,0.,1.)
    patina=noise(199,59)
    micro=noise(972,2155)
    abrasion=noise(556,711)*np.clip(broad*.16,0.,1.)
    wash=haze+.321*v+1.11*drag-.293*linework-.178*groove-age*(12+3*drag)
    wash+=micro*1.35+abrasion*3.62+broad*.26
    wash+=relief*(-11.+drag*3.50)+np.clip(.6-x,0.,1.)*age*(-9.)
    wash+=(np.minimum(patina,0.)-.5)*np.clip(groove*.086,0.,1.)*2.5
    wash+=np.clip((2.1-x)*.72,0,1)*np.clip((y+2.)*1.35,0.,1.)*np.minimum(0.,patina)*2.4
    if not su:
        # The sunlit perimeter carries a thinner strip of lighter, rubbed
        # silver paint. Keep scratches inside the original painted border.
        trim_mask=np.all(paint==np.array(silver,np.uint8),axis=2)
        border=cv.distanceTransform(trim_mask.astype(np.uint8),cv.DIST_L2,3)
        scuff=trim_mask*np.maximum(0.,1.-border/10.)
        chips=np.clip((noise(670,1490)-.74)*1.36,0.,1.)
        wash+=scuff*(9.*chips-5.+2.25*micro)+trim_mask*(1.45*patina)
        # A low contrast, softly sprayed field crosses the shoulder, fading
        # toward the wing tips. Preserve the nose colour and insignia.
        shoulder=np.clip((y+4.21)/1.75,0.,1.)*np.clip((6.6-y)/2.,0.,1.)
        shoulder=shoulder*np.clip((4.12-x)/2.36,0.,1.)*(.38 if low else 1.)
        variation_field=np.clip(noise(7,19)*3.7+noise(23,49)*1.7,-7.,7.)
        wash+=shoulder*(variation_field-1.6)
        v+=shoulder*variation_field*.9+trim_mask*6.-scuff*(20.+chips*10.)
    paint=np.clip(paint.astype('f')+wash[...,None],12,237).astype('uint8')
    packed=np.zeros_like(paint)
    packed[...,0]=255
    packed[...,1]=np.clip(np.round((128 if su else 122)+v*.69+haze*2.4+groove*.58+.31*linework+age*drag*4+broad*.88+abrasion*3.3-23*relief)//4*4,70,210).astype('uint8')
    packed[...,2]=np.clip(np.round((25 if su else 39)-v*.59+age*5+relief*29)//4*4,10,88).astype('uint8')
    height=cv.GaussianBlur(heightmap.astype('f'),(5,5),.84)
    slope=np.stack([-cv.Sobel(height,-1,1,0),cv.Sobel(height,-1,0,1)],axis=-1)
    slope/=10.53
    normal=np.full_like(paint,255)
    normal[...,:2]=np.clip(np.rint(128.+slope),0,255).astype('uint8')
    normal[...,2]=(127.5+np.sqrt(np.maximum(0.,127.5**2-(slope*slope).sum(-1)))).astype('uint8')
    return paint,packed,normal


def hero(sides, su, east):
    """Dedicated upper front-quarter UVs in native resolution.

    Draw the livery in saddle space (horizontal is longitudinal). The
    left/right sides have matching panel and fastener geometry but unique
    ageing and correctly oriented, independently set typography.
    """
    np.random.seed(381+su*40+east*2)
    h,w=1024,2048
    v=np.broadcast_to(((np.arange(h,dtype='f')[:,None]-32)/BROW_X+.23)*S,(h,w))
    u=np.broadcast_to((np.arange(w,dtype='f')/BROW_DENSITY+BROW_START+11.)*S,(h,w))
    paint,packed,normal=[cv.remap(t,v,u,cv.INTER_CUBIC) for t in sides]
    relief=np.full((h,w),128,np.uint8)
    joint=np.zeros_like(relief)
    satin=np.full_like(relief,125)
    dusk=(56,60,64)
    edge=(158,164,166)
    key=(74,79,83)
    pale=(181,184,180)
    def pt(z,x):return (round((z-BROW_START)*BROW_DENSITY),round(32+x*BROW_X))
    def pl(p):return [pt(*v) for v in p]
    def fill(p,t):stamp(paint,pl(p),t)
    def cut(p,depth=112,closed=False,rv=0):
        r=pl(p)
        stamp(joint,r,depth,1,closed)
        stamp(relief,r,128-int(depth*.45),1,closed)
        if not rv:return
        for (x0,y0),(x1,y1) in zip(r,r[1:]+r[:int(closed)]):
            n=hypot(x1-x0,y1-y0)
            if n<24:continue
            m=max(1,int(n/rv))
            for j in range(m):
                t=(j+.5)/m
                x=round(x0+t*(x1-x0)-6*(y1-y0)/n)
                y=round(y0+t*(y1-y0)+6*(x1-x0)/n)
                c=int(np.random.randint(76,119))
                cv.circle(joint,(x,y),2,c,1,cv.LINE_AA)
                cv.circle(relief,(x,y),2,87,-1,cv.LINE_AA)
                cv.circle(relief,(x,y+1),1,121,-1,cv.LINE_AA)
                cv.circle(joint,(x,y+1),1,28,-1,cv.LINE_AA)
    def cover(p,shade=118,depth=120,rv=27):
        stamp(satin,pl(p),shade)
        cut(p,depth,True,rv)
    def text(z,x,label,size,color=key):
        font=ImageFont.truetype(font_path,size)
        x0,y0,x1,y1=font.getbbox(label)
        image=Image.new('L',(x1-x0+6,y1-y0+6))
        ImageDraw.Draw(image).text((3-x0,3-y0),label,font=font,fill=255)
        data=np.array(image)
        if east:data=data[:,::-1]
        xx,yy=pt(z,x)
        hh,ww=data.shape
        dest=paint[yy-hh//2:yy-hh//2+hh,xx-ww//2:xx-ww//2+ww]
        dest[:]=dest.astype('f')+(np.array(color)-dest.astype('f'))*data[...,None]/255.
    def trim(p,th=2,tone=dusk):
        stamp(paint,pl(p),tone,th)
    def pin(z,x,r):
        a,b=pt(z,x)
        cv.ellipse(joint,(a,b),(r,round(r*1.17)),0.,0.,360.,94,1,cv.LINE_AA)
        cv.ellipse(relief,(a,b),(r,round(r*1.17)),0.,0.,360.,68,1,cv.LINE_AA)
        for j in range(6):
            p=a+round((r-5)*sin(j*pi/3)),b+round((r-5)*1.17*cos(j*pi/3))
            cv.circle(joint,p,1,116,1,cv.LINE_AA)
    if not su:
        rail=[(-7.196,.001),(-6.792,.172),(-6.368,.339),(-5.169,.344),(-4.673,.329),(-4.3,.184),(-4.018,.113),
              (-4.023,.559),(-4.107,.694),(-4.193,.743),(-5.957,.877),(-6.878,.904),(-7.139,.767),(-7.159,.505)]
        fill(rail,(98,101,104))
        cover(rail,98,122,23)
        cut([(-7.133,.767),(-6.841,.863),(-6.067,.847),(-4.21,.699),(-4.107,.616)],64)
        trim([(-5.11,.727),(-4.61,.68)],2,(149,153,150))
        trim([(-7.136,.294),(-6.986,.395),(-6.69,.522),(-6.351,.606),(-5.797,.638),(-5.22,.612),(-4.633,.548),(-4.255,.447),(-4.092,.353)],2,(130,134,134))
        cut([(-7.136,.305),(-6.986,.407),(-6.69,.534),(-6.351,.618),(-5.797,.65),(-5.22,.624),(-4.633,.56),(-4.255,.459),(-4.092,.365)],83,False,25)
        cut([(-6.919,.483),(-6.904,.748),(-6.855,.781)],87,False,27)
        trim([(-6.78,.678),(-6.503,.708)],4,(85,91,91))
        text(-5.616,.747,'R A I N L I N E',15,(153,158,158))
        text(-5.619,.778,'052  /  SERIES  I',9,(142,149,149))
        side=[(-7.49,1.045),(-7.298,.928),(-6.974,.934),(-6.868,1.131),(-7.44,1.126)]
        fill(side,(123,129,132))
        cover(side,102,108,25)
        trim([(-7.434,1.043),(-7.282,.96),(-7.005,.962),(-6.927,1.097),(-7.391,1.091)],2,(143,148,150))
        cut([(-7.427,1.051),(-7.265,.971),(-7.027,.971),(-6.938,1.094)],72)
        trim([(-7.272,1.004),(-7.187,1.004)],4,(90,97,101))
        cover([(-6.873,.928),(-5.817,.90),(-5.684,.986),(-5.687,1.226),(-6.652,1.231),(-6.817,1.094)],132,79,39)
        cut([(-5.662,1.233),(-5.189,1.247),(-5.088,1.206),(-4.213,1.181),(-4.06,1.232)],66)
        cover([(-4.933,1.016),(-4.837,.891),(-4.338,.855),(-4.286,.887),(-4.269,1.107),(-4.812,1.138)],103,114,27)
        trim([(-4.814,.915),(-4.368,.884),(-4.334,.902)],2,(148,154,156))
        pin(-5.28,1.071,32)
        pin(-5.471,1.093,11)
        text(-4.623,.973,'052',61,dusk)
        text(-4.614,1.045,'R A I N L I N E',11)
        text(-5.281,1.074,'C',18)
        text(-6.577,1.034,'A I R F R A M E',11,key)
        for k in range(4):
            text(-6.573,1.059+.021*k,['032   023   244   052','A2   7200   010','E4   0022   684','013   0001   302'][k],8)
        cx,cy=-6.234,1.058
        cut([(-6.801,1.163),(-6.746,1.235),(-6.749,1.316)],54)
        trim([(-5.155,.874),(-4.939,.865)],3,(183,183,169))
    else:
        rail=[(-8.220,.104),(-8.028,.499),(-7.763,.762),(-7.532,.878),(-7.212,.961),(-6.826,.964),(-6.395,.916),(-6.061,.821),(-5.706,.693),(-5.356,.459),(-5.077,.235),(-5.023,.074),(-5.589,.324),(-6.479,.557),(-7.186,.621)]
        fill(rail,(132,142,149))
        cover(rail,103,82,32)
        cut([(-7.641,.921),(-7.096,1.054),(-6.133,.964),(-5.149,.571)],73)
        cover([(-7.477,1.052),(-7.24,1.104),(-7.181,1.248),(-7.436,1.202)],136,81,28)
        text(-6.226,1.103,'057',47,(172,173,167))
        text(-6.224,1.102,'057',43,(106,103,97))
        trim([(-5.5,.819),(-4.82,.73),(-4.606,.668)],3,(162,169,169))
        cover(clipped(-5.13,1.115,.524,.207,.047),121,72)
        pin(-5.733,1.093,19)
        pin(-5.584,1.093,11)
        cx,cy=-6.862,1.144
    def tri(r):
        return [(cx,cy-r),(cx+r*1.14,cy+r*.64),(cx-r*1.14,cy+r*.64)]
    fill(tri(.084),dusk)
    fill(tri(.074),(191,135,71) if not su else (163,147,130))
    fill(tri(.055),dusk)
    text(cx,cy+.013,'57' if su else '52',10,(173,171,162))
    for j,s in enumerate(['S E R I E S   I','B 7    0 1    0 6','041  /  246 /  07']):
        text(cx+.216,cy-.027+j*.031,s,11 if j==0 else 9)
    trim([(cx+.118,cy-.053),(cx+.309,cy-.053)],1)
    for a,b in [(-4.634,1.245),(-6.123,1.292),(-5.666,1.269)]:
        for j in range(4):
            trim([(a+.053*j,b),(a+.031+.053*j,b)],1,key)
    # Relief stays subtle at close range. Wear concentrates around the rim
    # of inset panels, while a satin gradient follows the painted sheets.
    crease=cv.GaussianBlur(joint.astype('f'),(7,7),1.13)
    band=cv.GaussianBlur(joint.astype('f'),(0,0),6.)
    n=np.random.normal(0,1,(h,w)).astype('f')
    grain=cv.resize(np.random.normal(0,1,(318,147)).astype('f'),(w,h),interpolation=cv.INTER_CUBIC)
    body=satin.astype('f')-125.
    wash=-.33*joint-.232*crease+band*.21+body*.24
    fade=np.clip((u/S-2.65)*4,0.,1.)*np.clip((7.04-u/S)*6.,0.,1.)
    wash+=(grain*1.28+n*2.61+n*band*.21)*fade
    paint=np.clip(paint.astype('f')+wash[...,None],18,232).astype('uint8')
    packed[...,1]=np.clip(packed[...,1]+body*.93+crease*.71+grain*3.15*fade+n*2.4*fade,67,216).astype('uint8')
    packed[...,2]=np.clip(packed[...,2]-body*.526,0,119).astype('uint8')
    height=cv.GaussianBlur(relief.astype('f'),(5,5),.80)
    slope=np.stack([-cv.Sobel(height,-1,0,1),cv.Sobel(height,-1,1,0)],axis=-1)/7.38
    normal[:,:,:2]=np.clip(np.rint(normal[:,:,:2].astype('f')+slope),0,255).astype('uint8')
    normal[:,:,2]=(127.5+np.sqrt(np.maximum(0.,127.5**2-(slope*slope).sum(-1)))).astype('uint8')
    packed[...,1:] &= 252
    return tuple(np.ascontiguousarray(z.transpose((1,0,2))) for z in [paint,packed,normal])

if __name__=='__main__':
    for tag in sys.argv[1:] or ['f22','su57']:
        if tag not in ('f22', 'su57'):
            raise SystemExit('Expected f22 or su57')
        sides=[field(tag=='su57',low) for low in (False,True)]
        brow=[hero(sides[0],tag=='su57',east) for east in (False,True)]
        for k,suffix in enumerate(['paint.jpg','finish.png','slope.png']):
            data=np.hstack([sides[0][k],sides[1][k],np.vstack([a[k] for a in brow])])
            where=out/(tag+'-'+suffix)
            Image.fromarray(data).save(where,quality=95,subsampling=0,compress_level=5)
            print(where,where.stat().st_size,flush=True)
