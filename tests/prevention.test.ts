import { it } from 'node:test'
import assert from 'node:assert/strict'
import { preventionAt, vaccineGuide } from '../src/data/prevention'
import { vaccineSchema } from '../src/lib/vaccines'
it('classifies newborn prevention without moving or losing the existing RSV record ID', () => {
  const items = preventionAt('us',0)
  assert.equal(items.filter(x => x.guide.category === '선별검사').length,3)
  assert.equal(items.find(x=>x.id==='prevent-vitamin-k')?.guide.category,'예방 주사')
  assert.equal(vaccineGuide('us-0m-rsv','RSV 항체','출생 직후','us').category,'예방 주사')
  assert.equal(vaccineGuide('us-2m-dtap-1','DTaP','생후 2개월','us').category,'예방접종')
  assert.equal(preventionAt('us',2)[0].guide.category,'정기검진')
})
it('allows unknown completion date without weakening validation of vaccine dates', () => {
  assert.equal(vaccineSchema.safeParse({scheduleId:'prevent-hearing',name:'청력검사',date:''}).success,true)
  assert.equal(vaccineSchema.safeParse({scheduleId:'us-0m-hepb-1',name:'HepB',date:''}).success,false)
  assert.equal(vaccineSchema.safeParse({scheduleId:'prevent-hearing',name:'청력검사',date:'2099-99-99'}).success,false)
})
