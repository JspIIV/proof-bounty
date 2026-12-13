theorem split_stack_correct {α : Type} (zero : α) (q : List α)
    (placements : List (Option (Nat × Nat)))
    (h : tiles 0 (order placements)) (space : total (order placements) ≤ q.length) :
    let es := order placements
    (∀ i off exp, (i, off, exp) ∈ es ↔
      i < placements.length ∧ placements[i]?.getD none = some (off, exp)) ∧
    ∃ windows,
      carve 0 q es = some (windows, q.drop (total es)) ∧
      windows.map Prod.fst = es.map Prod.fst ∧
      windows.map (fun w => w.2.length) = es.map (fun e => 2 ^ e.2.2) ∧
      (windows.map Prod.snd).flatten = q.take (total es) ∧
      windows = es.map (fun e => (e.1, (q.drop e.2.1).take (2 ^ e.2.2))) ∧
      finish zero q placements = some
        ((List.range placements.length).map (fun i =>
          ((windows.find? (fun p => p.1 == i)).map Prod.snd).getD []),
          List.replicate (q.length - total es) zero)
