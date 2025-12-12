// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/token/ERC721/extensions/ERC721URIStorage.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title MyNFT
 * @dev 一个简单的 ERC721 NFT 合约，支持铸造和转移
 */
contract MyNFT is ERC721URIStorage, Ownable {
    uint256 private _tokenIdCounter;

    constructor(address initialOwner) ERC721("MyNFT", "MNFT") Ownable(initialOwner) {}

    /**
     * @dev 铸造一个新的 NFT
     * @param to NFT 接收者地址
     * @param tokenURI NFT 的元数据 URI
     * @return tokenId 新铸造的 NFT token ID
     */
    function mint(address to, string memory tokenURI) public onlyOwner returns (uint256) {
        uint256 tokenId = _tokenIdCounter;
        _tokenIdCounter++;
        _safeMint(to, tokenId);
        _setTokenURI(tokenId, tokenURI);
        return tokenId;
    }

    /**
     * @dev 获取下一个 token ID
     */
    function getNextTokenId() public view returns (uint256) {
        return _tokenIdCounter;
    }
}

