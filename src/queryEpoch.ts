// Invalidates in-flight read sharing whenever the source or its data is replaced.
let epoch = 0;
export const queryEpoch = () => epoch;
export const invalidateQueries = () => ++epoch;
