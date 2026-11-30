// A merge sort, written by hand. Array.prototype.sort is deliberately not used:
// the point of this Build is to own the algorithm and its costs.
//
// Merge sort is O(n log n) in every case: it splits the list in half until each
// piece has one item (log n levels), then merges them back (n work per level).
// Its cheaper cousin, insertion sort, is O(n^2) on bad input.
//
// It is STABLE because the merge takes from the left half whenever the two
// candidates compare equal (`compare(left, right) <= 0`). Sorting by date and
// breaking ties by title relies on that: two events on the same day keep the
// order their titles put them in.

function merge(left, right, compare) {
  const merged = [];
  let i = 0;
  let j = 0;

  while (i < left.length && j < right.length) {
    // <= keeps equal items in their original order, which is what makes this stable.
    if (compare(left[i], right[j]) <= 0) {
      merged.push(left[i]);
      i += 1;
    } else {
      merged.push(right[j]);
      j += 1;
    }
  }

  // Copy the tail of whichever side ran out. No comparisons are left to make.
  while (i < left.length) {
    merged.push(left[i]);
    i += 1;
  }
  while (j < right.length) {
    merged.push(right[j]);
    j += 1;
  }

  return merged;
}

// Deterministic, locale-independent string comparison. localeCompare would make
// the order depend on the machine's language settings, which makes tests flaky.
export function compareStrings(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function mergeSort(items, compare) {
  if (!Array.isArray(items)) {
    throw new TypeError('mergeSort expects an array');
  }
  if (typeof compare !== 'function') {
    throw new TypeError('mergeSort expects a compare function');
  }

  // A new array every time: the caller's list is never touched.
  const copy = items.slice();
  if (copy.length <= 1) return copy;

  const middle = Math.floor(copy.length / 2);
  // slice() so the recursive calls get their own arrays rather than sharing
  // the copy, which keeps each level independent and side-effect free.
  return merge(
    mergeSort(copy.slice(0, middle), compare),
    mergeSort(copy.slice(middle), compare),
    compare,
  );
}
