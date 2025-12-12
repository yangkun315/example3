// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/**
 * @title MockERC20
 * @dev 用于测试的 ERC20 代币合约
 */
contract MockERC20 is ERC20 {
    constructor(string memory name, string memory symbol) ERC20(name, symbol) {
        _mint(msg.sender, 1000000 * 10**18); // 初始铸造 100 万个代币
    }

    /**
     * @dev 任何人都可以铸造代币（仅用于测试）
     */
    function mint(address to, uint256 amount) public {
        _mint(to, amount);
    }
}

