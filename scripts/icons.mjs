import sharp from 'sharp'
await Promise.all([[192,'icon-192'],[512,'icon-512'],[180,'apple-touch-icon']].map(([size,name])=>sharp('public/icon.svg').resize(size,size).png().toFile('public/'+name+'.png')))
