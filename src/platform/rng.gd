class_name Uw2Rng
extends RefCounted
## Deterministic PRNG Rng behavior.

var _rng := RandomNumberGenerator.new()

func _init(seed_val: int = 0) -> void:
	if seed_val != 0:
		_rng.seed = seed_val
	else:
		_rng.randomize()

func random(n: int) -> int:
	if n <= 0:
		return 0
	return _rng.randi_range(0, n - 1)

func randf() -> float:
	return _rng.randf()
