import { describe, expect, it } from 'vitest'
import { newProfile, parseProfile, sampleProfile } from '../src/data/profile'
import { project } from '../src/engine'

describe('profiles', () => {
  it('survive saving and loading', () => {
    for (const profile of [newProfile('h1'), sampleProfile()]) {
      expect(parseProfile(JSON.parse(JSON.stringify(profile)))).toEqual(profile)
    }
  })

  it('are refused when damaged', () => {
    const damage = (change: (p: any) => void) => {
      const profile = structuredClone(sampleProfile())
      change(profile)
      return () => parseProfile(profile)
    }
    expect(() => parseProfile(null)).toThrow()
    expect(damage((p) => delete p.plan.assumptions.inflation)).toThrow('inflation')
    expect(damage((p) => (p.plan.accounts[0].balance = '5'))).toThrow('balance')
    expect(damage((p) => (p.plan.people = []))).toThrow('one or two people')
    expect(damage((p) => (p.schemaVersion = 2))).toThrow('different version')
    expect(damage((p) => (p.plan.housing = { kind: 'own' }))).toThrow('homeValue')
  })

  it('include a sample that projects', () => {
    const { rows } = project(sampleProfile().plan)
    expect(rows[0]!.ages).toEqual([48])
    expect(rows.at(-1)!.ages).toEqual([95])
  })
})
