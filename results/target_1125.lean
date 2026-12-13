theorem stage_tile_correct {A : Type} (mode : Mode) (msg : Nat → A) (zero : A)
    (width lanes rows t0 logStep octet n : Nat)
    (hw : lanes ≤ width) (ho : 8 * octet + 8 ≤ width)
    (hrows : ∀ i < n, t0 + i * 2 ^ logStep + 8 ≤ rows) :
    (∀ d < 64 * n,
      let i := d / 64
      let k := d % 8
      let s := d / 8 % 8
      let lane := 8 * octet + k
      i < n ∧ k < 8 ∧ s < 8 ∧ d = (i * 8 + s) * 8 + k ∧
      (lane < width - lanes →
        stage mode msg zero width lanes rows t0 logStep octet d = zero) ∧
      (width - lanes ≤ lane →
        (width - 1 - lane) * rows + t0 + i * 2 ^ logStep + s < lanes * rows ∧
        stage mode msg zero width lanes rows t0 logStep octet d =
          msg ((width - 1 - lane) * rows + t0 + i * 2 ^ logStep + s)))
