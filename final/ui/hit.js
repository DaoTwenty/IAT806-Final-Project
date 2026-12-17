// functions to check if a moouse hover "hits" a note
// behaviour is different if line or closed object

function inside(point, loop) {
    let [px, py] = point;
    let is_inside = false;
    // walk the edges
    for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
        let [xi, yi] = loop[i];
        let [xj, yj] = loop[j];
        // the ray's height is between the edge's two ends
        let spans = (yi > py) !== (yj > py);
        // and the edge crosses that height to the right of the point
        if (spans && px < (xj - xi) * (py - yi) / (yj - yi) + xi) {
            is_inside = !is_inside;
        }
    }
    return is_inside;
}

// is a screen point within max_dist pixels of a line? 
function near_line(point, path, view, max_dist) {
    let [mx, my] = point;
    for (let i = 0; i + 1 < path.length; i++) {
        // one segment, from A to B, on screen
        let [ax, ay] = view.to_screen(path[i][0], path[i][1]);
        let [bx, by] = view.to_screen(path[i + 1][0], path[i + 1][1]);
        let dx = bx - ax;
        let dy = by - ay;
        let len2 = dx * dx + dy * dy;
        // project the mouse onto the segment
        let u = len2 > 0 ? constrain(((mx - ax) * dx + (my - ay) * dy) / len2, 0, 1) : 0;
        // distance from the mouse to the closest point of the segment
        if (dist(mx, my, ax + u * dx, ay + u * dy) < max_dist) {
            return true;
        }
    }
    return false;
}

// area of an outline's bounding box 
function box_area(outline) {
    let xs = outline.map(p => p[0]);
    let ys = outline.map(p => p[1]);
    return (max(xs) - min(xs)) * (max(ys) - min(ys));
}
