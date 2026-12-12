/** Node-free pieces of the generator the editor uses too (the renderer must not pull in the generator itself). */

export function pascal(id: string): string {
  return id.split(/[_/]/).filter(Boolean).map((part) => part[0].toUpperCase() + part.slice(1)).join("");
}

export function customStub(packageName: string, className: string): string {
  return `package ${packageName};

/** Custom code of this mod. MCEdge copies this file into the build as it is. */
public final class ${className} {
    private ${className}() {}
}
`;
}
